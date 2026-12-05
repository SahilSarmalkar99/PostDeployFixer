import axios from "axios";

export async function runAgent(payload) {
  try {
    const response = await axios.post(`${process.env.AGENT_URL}/agent/run-flow`, payload, {
      headers: { "X-Agent-Key": process.env.AGENT_KEY },
      timeout: 180000,
    });
    return response.data;
  } catch (error) {
    console.error("[agent] run-flow request failed", {
      status: error.response?.status,
      response: error.response?.data,
      message: error.message,
      runId: payload?.run_id,
    });
    throw error;
  }
}

export async function generateAgent(payload) {
  const response = await axios.post(`${process.env.AGENT_URL}/agent/generate-flow`, payload, {
    headers: { "X-Agent-Key": process.env.AGENT_KEY },
    timeout: 60000,
  });
  return response.data;
}

export async function runAutoScan(payload) {
  const response = await axios.post(`${process.env.AGENT_URL}/agent/auto-scan`, payload, {
    headers: { "X-Agent-Key": process.env.AGENT_KEY }, timeout: 300000,
  });
  return response.data;
}
