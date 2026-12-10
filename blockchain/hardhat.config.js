require("@nomicfoundation/hardhat-toolbox");

module.exports = {
  solidity: {
    version: "0.8.24",
    settings: { optimizer: { enabled: true, runs: 200 }, viaIR: true },
  },
  networks: {
    // `npx hardhat node` exposes this at http://127.0.0.1:8545
    localhost: { url: "http://127.0.0.1:8545" },
    // Example public testnet (fill .env to use):
    // sepolia: { url: process.env.SEPOLIA_RPC_URL, accounts: [process.env.DEPLOYER_KEY] },
  },
};

// Offline fallback: set USE_SOLCJS=1 to compile with the bundled solc-js
// instead of downloading the native compiler (useful behind firewalls).
if (process.env.USE_SOLCJS) {
  const { subtask } = require("hardhat/config");
  const { TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD } = require("hardhat/builtin-tasks/task-names");
  subtask(TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD, async (args, hre, runSuper) => {
    if (args.solcVersion === "0.8.24") {
      const compilerPath = require.resolve("solc/soljson.js");
      return { compilerPath, isSolcJs: true, version: args.solcVersion, longVersion: require("solc").version() };
    }
    return runSuper();
  });
}
