const { expect } = require("chai");
const { ethers } = require("hardhat");

const Role = { None: 0, Viewer: 1, Investigator: 2, Admin: 3 };
const Action = { Registered: 0, Verified: 1, TamperDetected: 2, Accessed: 3, Transferred: 4, Note: 5 };

const sha = (s) => ethers.sha256(ethers.toUtf8Bytes(s));

describe("EvidenceRegistry", function () {
  let registry, admin, investigator, viewer, outsider;

  beforeEach(async () => {
    [admin, investigator, viewer, outsider] = await ethers.getSigners();
    registry = await (await ethers.getContractFactory("EvidenceRegistry")).deploy();
    await registry.grantRole(investigator.address, Role.Investigator);
    await registry.grantRole(viewer.address, Role.Viewer);
  });

  async function register(id = "EVD-1", content = "original file") {
    return registry.connect(investigator).registerEvidence(
      id, sha(content), "bafy-test-cid", "CASE-42", "image/jpeg", 1234, sha("{}"), "Insp. Rao"
    );
  }

  it("makes the deployer admin", async () => {
    expect(await registry.roles(admin.address)).to.equal(Role.Admin);
  });

  it("only admin can grant roles", async () => {
    await expect(registry.connect(investigator).grantRole(outsider.address, Role.Admin))
      .to.be.revertedWith("EvidenceRegistry: admin only");
  });

  it("registers evidence and stores the record", async () => {
    await expect(register()).to.emit(registry, "EvidenceRegistered");
    const ev = await registry.getEvidence("EVD-1");
    expect(ev.sha256Hash).to.equal(sha("original file"));
    expect(ev.caseId).to.equal("CASE-42");
    expect(ev.uploader).to.equal(investigator.address);
    expect(await registry.evidenceCount()).to.equal(1n);
    expect(await registry.findByHash(sha("original file"))).to.equal("EVD-1");
  });

  it("blocks viewers and outsiders from registering", async () => {
    await expect(registry.connect(viewer).registerEvidence("X", sha("a"), "", "", "", 0, ethers.ZeroHash, ""))
      .to.be.revertedWith("EvidenceRegistry: investigator only");
    await expect(registry.connect(outsider).registerEvidence("X", sha("a"), "", "", "", 0, ethers.ZeroHash, ""))
      .to.be.revertedWith("EvidenceRegistry: investigator only");
  });

  it("rejects duplicate IDs and duplicate files", async () => {
    await register();
    await expect(register("EVD-1", "other")).to.be.revertedWith("EvidenceRegistry: id already registered");
    await expect(register("EVD-2", "original file")).to.be.revertedWith("EvidenceRegistry: identical file already registered");
  });

  it("checkHash detects match and tampering", async () => {
    await register();
    expect(await registry.checkHash("EVD-1", sha("original file"))).to.equal(true);
    expect(await registry.checkHash("EVD-1", sha("original file!"))).to.equal(false);
  });

  it("verifyAndRecord writes Verified / TamperDetected to custody log", async () => {
    await register();
    await registry.connect(viewer).verifyAndRecord("EVD-1", sha("original file"), "Auditor");
    await registry.connect(viewer).verifyAndRecord("EVD-1", sha("tampered"), "Auditor");
    const log = await registry.getCustodyLog("EVD-1");
    expect(log.length).to.equal(3);
    expect(log[0].action).to.equal(Action.Registered);
    expect(log[1].action).to.equal(Action.Verified);
    expect(log[2].action).to.equal(Action.TamperDetected);
    expect(log[2].details).to.contain("Hash mismatch");
  });

  it("restricts manual custody entries to non-reserved actions", async () => {
    await register();
    await registry.connect(viewer).recordCustody("EVD-1", Action.Accessed, "Analyst", "Downloaded for review");
    await expect(registry.connect(viewer).recordCustody("EVD-1", Action.Verified, "x", "fake"))
      .to.be.revertedWith("EvidenceRegistry: action reserved");
    await expect(registry.connect(outsider).recordCustody("EVD-1", Action.Note, "x", "y"))
      .to.be.revertedWith("EvidenceRegistry: not authorised");
  });

  it("reverts on unknown evidence", async () => {
    await expect(registry.getEvidence("NOPE")).to.be.revertedWith("EvidenceRegistry: unknown evidence");
  });
});
