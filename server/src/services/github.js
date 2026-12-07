import jwt from "jsonwebtoken";
import axios from "axios";

const apiHeaders = { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };

function appId() {
  const value = String(process.env.GITHUB_APP_ID || "").trim();
  if (!value) throw new Error("GitHub App is not configured on FlowCheck.");
  if (!Number.isSafeInteger(Number(value)) || Number(value) <= 0) throw new Error("GITHUB_APP_ID must be the numeric GitHub App ID.");
  return Number(value);
}

function privateKey() {
  const value = String(process.env.GITHUB_PRIVATE_KEY || "").replace(/\\n/g, "\n").trim();
  if (!value) throw new Error("GitHub App private key is not configured on FlowCheck.");
  return value;
}

export function createGitHubAppJwt() {
  const now = Math.floor(Date.now() / 1000);
  return jwt.sign({ iat: now - 60, exp: now + 8 * 60, iss: appId() }, privateKey(), { algorithm: "RS256" });
}

export async function getGitHubInstallation(installationId) {
  const response = await axios.get(`https://api.github.com/app/installations/${installationId}`, {
    headers: { ...apiHeaders, Authorization: `Bearer ${createGitHubAppJwt()}` },
  });
  return response.data;
}

export async function createGitHubInstallationToken(installationId) {
  const response = await axios.post(`https://api.github.com/app/installations/${installationId}/access_tokens`, {}, {
    headers: { ...apiHeaders, Authorization: `Bearer ${createGitHubAppJwt()}` },
  });
  return response.data.token;
}

export async function listGitHubInstallationRepositories(installationId) {
  const token = await createGitHubInstallationToken(installationId);
  const repositories = [];
  let page = 1;
  while (page <= 10) {
    const response = await axios.get("https://api.github.com/installation/repositories", {
      headers: { ...apiHeaders, Authorization: `Bearer ${token}` },
      params: { per_page: 100, page },
    });
    repositories.push(...(response.data.repositories || []));
    if (!(response.data.repositories || []).length || repositories.length >= Number(response.data.total_count || 0)) break;
    page += 1;
  }
  return repositories;
}

