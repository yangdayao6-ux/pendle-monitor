const { ethers } = require("ethers");
const axios = require("axios");

// ======================== 配置 (Configuration) ========================
const TG_TOKEN = process.env.TG_TOKEN;
const TG_CHATID = process.env.TG_CHATID;

// 必须检查环境变量 (Environment variable check is mandatory)
if (!TG_TOKEN || !TG_CHATID) {
  console.error("❌ 请先设置环境变量 TG_TOKEN 和 TG_CHATID，否则无法运行。 (Please set the environment variables TG_TOKEN and TG_CHATID to run.)");
  process.exit(1);
}

// Pendle Factory ABI (监听 Pool 创建事件) (Listen for Pool creation events)
const FACTORY_ABI = [
  "event CreateMarket(address indexed market, address indexed SY, address indexed PT, address YT)"
];

// 优化: 更换为更稳定的 RPC 节点
// Optimization: Replaced with more stable RPC nodes
const CHAINS = {
  arbitrum: {
    name: "Arbitrum",
    // 使用 Alchemy 的 WebSocket URL
    rpc: "wss://arb-mainnet.g.alchemy.com/v2/B0xb02GrIDZIvU3ZzDdV9",
    explorer: "https://arbiscan.io",
    factories: {
      V3: "0xEb38531db128EcA928aea1B1CE9E5609B15ba146",
      V4: "0xc7F8F9F1DdE1104664b6fC8F33E49b169C12F41E",
      V5: "0xFF29e023910FB9bfc86729c1050AF193A45a0C0c"
    },
    startBlock: 115000000
  }
};

// ======================== 工具函数 (Utility Functions) ========================
async function sendTGMessage(text) {
  try {
    await axios.post(`https://api.telegram.org/bot${TG_TOKEN}/sendMessage`, {
      chat_id: TG_CHATID,
      text
    });
  } catch (err) {
    console.error("❌ TG消息发送失败 (TG message sending failed):", err.message);
  }
}

function getFactoryContract(chain, version) {
  const rpc = CHAINS[chain].rpc;
  // 切换到 ethers.WebSocketProvider
  const provider = new ethers.WebSocketProvider(rpc);
  const address = CHAINS[chain].factories[version];

  if (!address) {
    throw new Error(`❌ 未找到 ${chain} 的 ${version} 工厂地址，请检查配置 (Factory address for ${version} on ${chain} not found, please check the configuration)`);
  }

  return new ethers.Contract(address, FACTORY_ABI, provider);
}

// ======================== 主逻辑 (Main Logic) ========================
async function monitor() {
  console.log("🚀 Pendle 多链池子监控启动... (Pendle multi-chain pool monitor started...)");

  const connectAndListen = async (chain, cfg, version, address) => {
    try {
      const contract = getFactoryContract(chain, version);
      const provider = contract.runner;

      contract.on("CreateMarket", async (market, SY, PT, YT, event) => {
        // ENS 名称检查与处理
        const resolveName = async (addr) => {
          try {
            const name = await provider.lookupAddress(addr);
            return name || addr; // 如果解析到名称则返回名称，否则返回地址
          } catch (e) {
            return addr; // 解析失败，直接返回地址
          }
        };

        const resolvedMarket = await resolveName(market);
        const resolvedSY = await resolveName(SY);
        const resolvedPT = await resolveName(PT);
        const resolvedYT = await resolveName(YT);

        const msg = `🔔 [${cfg.name} ${version}] 新池子上线\n` +
          `🆔 Market: ${resolvedMarket}\n` +
          `SY: ${resolvedSY}\nPT: ${resolvedPT}\nYT: ${resolvedYT}\n` +
          `Tx: ${cfg.explorer}/tx/${event.log.transactionHash}`;
        
        console.log(msg);
        await sendTGMessage(msg);
      });

      console.log(`✅ 正在监听 ${cfg.name} ${version} 工厂: ${address} (Now listening on ${cfg.name} ${version} factory: ${address})`);
    } catch (err) {
      console.error(`❌ ${cfg.name} ${version} 连接错误，正在重试... (Connection error on ${cfg.name} ${version}, retrying...)`, err.message);
      // 等待 5 秒后重试
      await new Promise(resolve => setTimeout(resolve, 5000));
      // 递归调用函数，尝试重新连接
      connectAndListen(chain, cfg, version, address);
    }
  };

  for (const [chain, cfg] of Object.entries(CHAINS)) {
    for (const [version, address] of Object.entries(cfg.factories)) {
      connectAndListen(chain, cfg, version, address);
    }
  }

  // 必须的心跳消息，每小时推送一次 (Mandatory heartbeat message, pushed once per hour)
  setInterval(async () => {
    const time = new Date().toLocaleString();
    await sendTGMessage(`💓 心跳: 监控正常运行中 (${time}) (Heartbeat: Monitor is running normally)`);
    console.log(`💓 心跳已发送 (${time}) (Heartbeat sent)`);
  }, 60 * 60 * 1000);
}

monitor().catch(err => {
  console.error("❌ 监控程序异常 (Monitoring program exception):", err);
});