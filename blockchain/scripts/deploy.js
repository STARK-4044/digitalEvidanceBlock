// Deploys EvidenceRegistry and writes address + ABI to ../backend/src/contract/
// so the backend picks it up automatically.
const { ethers, network, artifacts } = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  const [deployer, investigator, viewer] = await ethers.getSigners();
  const registry = await (await ethers.getContractFactory("EvidenceRegistry")).deploy();
  await registry.waitForDeployment();
  const address = await registry.getAddress();
  console.log(`EvidenceRegistry deployed to ${address} on ${network.name}`);

  // On the local dev chain, give demo accounts their on-chain roles.
  if (network.name === "localhost" || network.name === "hardhat") {
    await (await registry.grantRole(investigator.address, 2)).wait();
    await (await registry.grantRole(viewer.address, 1)).wait();
    console.log(`Investigator role -> ${investigator.address}`);
    console.log(`Viewer role       -> ${viewer.address}`);
  }

  const outDir = path.join(__dirname, "..", "..", "backend", "src", "contract");
  fs.mkdirSync(outDir, { recursive: true });
  const artifact = await artifacts.readArtifact("EvidenceRegistry");
  fs.writeFileSync(
    path.join(outDir, "EvidenceRegistry.json"),
    JSON.stringify({ address, network: network.name, chainId: Number((await ethers.provider.getNetwork()).chainId), abi: artifact.abi }, null, 2)
  );
  console.log(`ABI + address written to ${outDir}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
