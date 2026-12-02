import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";

/**
 * Google Drive storage for exported videos (phase 1: outputs only).
 *
 * Design notes:
 * - Scope is `drive.file` only: the app can see/manage just the files and
 *   folders it creates — never the user's other Drive content.
 * - The per-user OAuth refresh token lives on the users row
 *   (users.google_refresh_token, captured by the Google login callback);
 *   this module only exchanges it for short-lived access tokens.
 * - Uploads are a POST-RENDER step: rendering keeps reading/writing local
 *   disk exactly as before, and only the finished file is pushed to Drive
 *   when the user asks. Nothing in the render pipeline imports this file.
 */

const DRIVE_API = "https://www.googleapis.com/drive/v3";
const DRIVE_UPLOAD_API = "https://www.googleapis.com/upload/drive/v3";
export const DRIVE_FOLDER_NAME = "AI Video Studio";

export async function getDriveAccessToken(refreshToken: string): Promise<string> {
  const clientId = process.env.GOOGLE_CLIENT_ID ?? "";
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET ?? "";
  if (!clientId || !clientSecret) {
    throw new Error("Google OAuth is not configured (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).");
  }
  const resp = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  if (!resp.ok) {
    throw new Error(`Google token refresh failed (${resp.status}): ${await resp.text()}`);
  }
  const data = (await resp.json()) as { access_token?: string };
  if (!data.access_token) throw new Error("Google token refresh returned no access token.");
  return data.access_token;
}

// Folder id cache per user email — the folder is created by the app under
// the user's own Drive, so ids are only valid for that user's token.
const folderIdByEmail = new Map<string, string>();

export async function ensureDriveFolder(accessToken: string, ownerEmail: string): Promise<string> {
  const cached = folderIdByEmail.get(ownerEmail);
  if (cached) return cached;
  const query = `name = '${DRIVE_FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const listResp = await fetch(`${DRIVE_API}/files?q=${encodeURIComponent(query)}&fields=files(id,name)`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!listResp.ok) {
    throw new Error(`Drive folder lookup failed (${listResp.status}): ${await listResp.text()}`);
  }
  const list = (await listResp.json()) as { files?: Array<{ id: string }> };
  if (list.files?.length) {
    folderIdByEmail.set(ownerEmail, list.files[0].id);
    return list.files[0].id;
  }
  const createResp = await fetch(`${DRIVE_API}/files`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ name: DRIVE_FOLDER_NAME, mimeType: "application/vnd.google-apps.folder" }),
  });
  if (!createResp.ok) {
    throw new Error(`Drive folder create failed (${createResp.status}): ${await createResp.text()}`);
  }
  const folder = (await createResp.json()) as { id: string };
  folderIdByEmail.set(ownerEmail, folder.id);
  return folder.id;
}

export async function uploadFileToDrive(
  accessToken: string,
  folderId: string,
  localPath: string,
  displayName: string,
): Promise<{ id: string; webViewLink: string }> {
  const info = await stat(localPath);
  // Resumable upload: initiate a session, then stream the file — exported
  // videos are far too large to buffer in memory on a 512MB free instance.
  const initResp = await fetch(`${DRIVE_UPLOAD_API}/files?uploadType=resumable&fields=id,webViewLink`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      "X-Upload-Content-Type": "video/mp4",
      "X-Upload-Content-Length": String(info.size),
    },
    body: JSON.stringify({ name: displayName, parents: [folderId] }),
  });
  if (!initResp.ok) {
    throw new Error(`Drive upload init failed (${initResp.status}): ${await initResp.text()}`);
  }
  const sessionUrl = initResp.headers.get("location");
  if (!sessionUrl) throw new Error("Drive upload init returned no session URL.");
  const putInit: Record<string, unknown> = {
    method: "PUT",
    headers: { "Content-Length": String(info.size), "Content-Type": "video/mp4" },
    body: createReadStream(localPath),
    duplex: "half", // required by Node fetch for stream bodies
  };
  const putResp = await fetch(sessionUrl, putInit as RequestInit);
  if (!putResp.ok) {
    throw new Error(`Drive upload failed (${putResp.status}): ${await putResp.text()}`);
  }
  const file = (await putResp.json()) as { id: string; webViewLink?: string };
  return { id: file.id, webViewLink: file.webViewLink ?? `https://drive.google.com/file/d/${file.id}/view` };
}
