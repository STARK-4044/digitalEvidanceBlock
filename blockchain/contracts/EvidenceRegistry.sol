// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title EvidenceRegistry
 * @notice Tamper-resistant registry of digital evidence fingerprints.
 *         Only the SHA-256 hash, storage pointer (CID) and minimal metadata
 *         are stored on-chain. The evidence file itself lives off-chain
 *         (IPFS or encrypted local storage).
 *
 *         Every action on a piece of evidence (registration, verification,
 *         access, transfer) is appended to an on-chain chain-of-custody log.
 */
contract EvidenceRegistry {
    // ───────────────────────────── Roles ─────────────────────────────
    enum Role { None, Viewer, Investigator, Admin }

    mapping(address => Role) public roles;

    // ──────────────────────────── Evidence ───────────────────────────
    struct Evidence {
        string evidenceId;      // human-readable ID, e.g. EVD-2026-000001
        bytes32 sha256Hash;     // SHA-256 of the original file
        string cid;             // storage pointer (IPFS CID or local content address)
        string caseId;          // case / incident the evidence belongs to
        string fileType;        // MIME type
        uint256 fileSize;       // bytes
        bytes32 metadataHash;   // SHA-256 of the off-chain metadata JSON
        address uploader;       // wallet that registered it
        string uploaderName;    // investigator name / badge
        uint256 timestamp;      // block timestamp of registration
        bool exists;
    }

    enum Action { Registered, Verified, TamperDetected, Accessed, Transferred, Note }

    struct CustodyEntry {
        Action action;
        address actor;
        string actorName;
        string details;
        uint256 timestamp;
    }

    mapping(string => Evidence) private evidences;
    mapping(string => CustodyEntry[]) private custody;
    mapping(bytes32 => string) private hashToEvidenceId; // duplicate detection / lookup
    string[] private evidenceIds;

    // ───────────────────────────── Events ────────────────────────────
    event RoleGranted(address indexed account, Role role, address indexed by);
    event EvidenceRegistered(string evidenceId, bytes32 indexed sha256Hash, string caseId, address indexed uploader, uint256 timestamp);
    event CustodyRecorded(string evidenceId, Action action, address indexed actor, uint256 timestamp);
    event VerificationResult(string evidenceId, bytes32 submittedHash, bool matched, address indexed verifier, uint256 timestamp);

    // ──────────────────────────── Modifiers ──────────────────────────
    modifier onlyAdmin() {
        require(roles[msg.sender] == Role.Admin, "EvidenceRegistry: admin only");
        _;
    }

    modifier onlyInvestigator() {
        require(roles[msg.sender] >= Role.Investigator, "EvidenceRegistry: investigator only");
        _;
    }

    modifier onlyViewer() {
        require(roles[msg.sender] >= Role.Viewer, "EvidenceRegistry: not authorised");
        _;
    }

    modifier evidenceExists(string memory evidenceId) {
        require(evidences[evidenceId].exists, "EvidenceRegistry: unknown evidence");
        _;
    }

    constructor() {
        roles[msg.sender] = Role.Admin;
        emit RoleGranted(msg.sender, Role.Admin, msg.sender);
    }

    // ───────────────────────────── Admin ─────────────────────────────
    function grantRole(address account, Role role) external onlyAdmin {
        require(account != address(0), "EvidenceRegistry: zero address");
        roles[account] = role;
        emit RoleGranted(account, role, msg.sender);
    }

    // ─────────────────────────── Registration ────────────────────────
    function registerEvidence(
        string calldata evidenceId,
        bytes32 sha256Hash,
        string calldata cid,
        string calldata caseId,
        string calldata fileType,
        uint256 fileSize,
        bytes32 metadataHash,
        string calldata uploaderName
    ) external onlyInvestigator {
        require(bytes(evidenceId).length > 0, "EvidenceRegistry: empty id");
        require(sha256Hash != bytes32(0), "EvidenceRegistry: empty hash");
        require(!evidences[evidenceId].exists, "EvidenceRegistry: id already registered");
        require(bytes(hashToEvidenceId[sha256Hash]).length == 0, "EvidenceRegistry: identical file already registered");

        evidences[evidenceId] = Evidence({
            evidenceId: evidenceId,
            sha256Hash: sha256Hash,
            cid: cid,
            caseId: caseId,
            fileType: fileType,
            fileSize: fileSize,
            metadataHash: metadataHash,
            uploader: msg.sender,
            uploaderName: uploaderName,
            timestamp: block.timestamp,
            exists: true
        });
        hashToEvidenceId[sha256Hash] = evidenceId;
        evidenceIds.push(evidenceId);

        emit EvidenceRegistered(evidenceId, sha256Hash, caseId, msg.sender, block.timestamp);
        _addCustody(evidenceId, Action.Registered, uploaderName, "Evidence registered and hash anchored on-chain");
    }

    // ─────────────────────────── Verification ────────────────────────
    /// @notice Pure read-only check; costs no gas when called off-chain.
    function checkHash(string calldata evidenceId, bytes32 submittedHash)
        external view evidenceExists(evidenceId) returns (bool)
    {
        return evidences[evidenceId].sha256Hash == submittedHash;
    }

    /// @notice Verification that is also written to the custody log.
    function verifyAndRecord(string calldata evidenceId, bytes32 submittedHash, string calldata verifierName)
        external onlyViewer evidenceExists(evidenceId) returns (bool matched)
    {
        matched = evidences[evidenceId].sha256Hash == submittedHash;
        emit VerificationResult(evidenceId, submittedHash, matched, msg.sender, block.timestamp);
        _addCustody(
            evidenceId,
            matched ? Action.Verified : Action.TamperDetected,
            verifierName,
            matched ? "Integrity verified: hash matches on-chain record"
                    : string(abi.encodePacked("Hash mismatch: submitted 0x", _toHex(submittedHash)))
        );
    }

    // ─────────────────────────── Custody log ─────────────────────────
    function recordCustody(string calldata evidenceId, Action action, string calldata actorName, string calldata details)
        external onlyViewer evidenceExists(evidenceId)
    {
        require(action == Action.Accessed || action == Action.Transferred || action == Action.Note,
            "EvidenceRegistry: action reserved");
        _addCustody(evidenceId, action, actorName, details);
    }

    function _addCustody(string memory evidenceId, Action action, string memory actorName, string memory details) internal {
        custody[evidenceId].push(CustodyEntry(action, msg.sender, actorName, details, block.timestamp));
        emit CustodyRecorded(evidenceId, action, msg.sender, block.timestamp);
    }

    // ───────────────────────────── Reads ─────────────────────────────
    function getEvidence(string calldata evidenceId) external view evidenceExists(evidenceId) returns (Evidence memory) {
        return evidences[evidenceId];
    }

    function getCustodyLog(string calldata evidenceId) external view evidenceExists(evidenceId) returns (CustodyEntry[] memory) {
        return custody[evidenceId];
    }

    function findByHash(bytes32 sha256Hash) external view returns (string memory) {
        return hashToEvidenceId[sha256Hash];
    }

    function evidenceCount() external view returns (uint256) {
        return evidenceIds.length;
    }

    function evidenceIdAt(uint256 index) external view returns (string memory) {
        return evidenceIds[index];
    }

    // ──────────────────────────── Helpers ────────────────────────────
    function _toHex(bytes32 data) internal pure returns (string memory) {
        bytes memory alphabet = "0123456789abcdef";
        bytes memory str = new bytes(64);
        for (uint256 i = 0; i < 32; i++) {
            str[i * 2] = alphabet[uint8(data[i] >> 4)];
            str[i * 2 + 1] = alphabet[uint8(data[i] & 0x0f)];
        }
        return string(str);
    }
}
