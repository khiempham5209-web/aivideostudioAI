import { createReadStream } from "node:fs";
import { mkdir, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { Readable } from "node:stream";
import { DeleteObjectCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { addTraffic } from "../server-traffic.js";

function configured() {
  return Boolean(
    process.env.R2_ACCOUNT_ID &&
    process.env.R2_ACCESS_KEY_ID &&
    process.env.R2_SECRET_ACCESS_KEY &&
    process.env.R2_BUCKET,
  );
}

function client() {
  if (!configured()) throw new Error("R2 is not configured");
  return new S3Client({
    region: "auto",
    endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: process.env.R2_ACCESS_KEY_ID!,
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY!,
    },
  });
}

export function isR2Configured() {
  return configured();
}

export function r2Uri(key: string) {
  return `r2://${process.env.R2_BUCKET}/${key.replace(/^\/+/, "")}`;
}

export function parseR2Uri(uri: string) {
  const match = uri.match(/^r2:\/\/([^/]+)\/(.+)$/);
  if (!match) throw new Error(`Invalid R2 uri: ${uri}`);
  return { bucket: match[1], key: match[2] };
}

export async function uploadFileToR2(localPath: string, key: string, contentType = "application/octet-stream") {
  const bucket = process.env.R2_BUCKET!;
  await client().send(new PutObjectCommand({
    Bucket: bucket,
    Key: key.replace(/^\/+/, ""),
    Body: createReadStream(localPath),
    ContentType: contentType,
  }));
  addTraffic("files", (await stat(localPath).catch(() => null))?.size ?? 0);
  return r2Uri(key);
}

export async function uploadBufferToR2(buffer: Buffer, key: string, contentType = "application/octet-stream") {
  const bucket = process.env.R2_BUCKET!;
  await client().send(new PutObjectCommand({
    Bucket: bucket,
    Key: key.replace(/^\/+/, ""),
    Body: buffer,
    ContentType: contentType,
  }));
  addTraffic("files", buffer.length);
  return r2Uri(key);
}

export async function downloadR2ToFile(uri: string, targetPath: string) {
  const { bucket, key } = parseR2Uri(uri);
  const result = await client().send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  if (!result.Body) throw new Error(`R2 object has no body: ${uri}`);
  const chunks: Buffer[] = [];
  for await (const chunk of result.Body as Readable) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  await mkdir(dirname(targetPath), { recursive: true });
  await writeFile(targetPath, Buffer.concat(chunks));
  return targetPath;
}

export async function downloadR2Buffer(uri: string): Promise<Buffer> {
  const { bucket, key } = parseR2Uri(uri);
  const result = await client().send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  if (!result.Body) throw new Error(`R2 object has no body: ${uri}`);
  const chunks: Buffer[] = [];
  for await (const chunk of result.Body as Readable) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

export async function signedR2Url(uri: string, expiresIn = 900, downloadName?: string) {
  const { bucket, key } = parseR2Uri(uri);
  return getSignedUrl(client(), new GetObjectCommand({
    Bucket: bucket, Key: key,
    ...(downloadName ? { ResponseContentDisposition: `attachment; filename*=UTF-8''${encodeURIComponent(downloadName)}` } : {}),
  }), { expiresIn });
}

export async function signedR2UploadUrl(key: string, contentType = "application/octet-stream", expiresIn = 900) {
  const bucket = process.env.R2_BUCKET!;
  const objectKey = key.replace(/^\/+/, "");
  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: objectKey,
    ContentType: contentType,
  });
  return {
    uploadUrl: await getSignedUrl(client(), command, { expiresIn }),
    filePath: r2Uri(objectKey),
    key: objectKey,
    expiresIn,
  };
}

/** A link anyone holding it can PUT one file to, whatever its type. */
export async function signedR2SlotUrl(key: string, expiresIn: number): Promise<string> {
  return getSignedUrl(client(), new PutObjectCommand({ Bucket: process.env.R2_BUCKET!, Key: key }), { expiresIn });
}

export async function deleteR2Object(uri: string) {
  const { bucket, key } = parseR2Uri(uri);
  await client().send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
}

export interface R2ObjectInfo {
  key: string;
  size: number;
  lastModified: string | null;
}

/** Lists EVERY object in the configured bucket (paginated, 1000/page) —
 *  the ground truth for the storage-usage scan. Sizes and timestamps come
 *  from Cloudflare itself, independent of what the app DB thinks exists. */
export async function listAllR2Objects(): Promise<R2ObjectInfo[]> {
  const bucket = process.env.R2_BUCKET!;
  const s3 = client();
  const objects: R2ObjectInfo[] = [];
  let continuationToken: string | undefined;
  do {
    const page = await s3.send(new ListObjectsV2Command({
      Bucket: bucket,
      ContinuationToken: continuationToken,
      MaxKeys: 1000,
    }));
    for (const obj of page.Contents ?? []) {
      if (!obj.Key) continue;
      objects.push({
        key: obj.Key,
        size: obj.Size ?? 0,
        lastModified: obj.LastModified ? obj.LastModified.toISOString() : null,
      });
    }
    continuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (continuationToken);
  return objects;
}

export async function listR2Prefix(prefix: string): Promise<R2ObjectInfo[]> {
  // "<owner>/<project>/" or "<owner>/chat/<thread>/" only: a shorter prefix
  // would take other projects along.
  if (!/^[^/]+\/(chat\/)?[^/]{6,}\/$/.test(prefix)) throw new Error("Đường dẫn trên R2 không hợp lệ.");
  const s3 = client();
  const out: R2ObjectInfo[] = [];
  let token: string | undefined;
  do {
    const page = await s3.send(new ListObjectsV2Command({ Bucket: process.env.R2_BUCKET!, Prefix: prefix, ContinuationToken: token, MaxKeys: 1000 }));
    for (const obj of page.Contents ?? []) if (obj.Key?.startsWith(prefix)) out.push({ key: obj.Key, size: obj.Size ?? 0, lastModified: obj.LastModified?.toISOString() ?? null });
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (token);
  return out;
}
export async function r2PrefixSize(prefix: string): Promise<number> {
  return (await listR2Prefix(prefix)).reduce((sum, o) => sum + o.size, 0);
}
/** Every object of one project, exported videos and old drafts included. */
export async function deleteR2Prefix(prefix: string): Promise<number> {
  const objects = await listR2Prefix(prefix);
  for (const o of objects) await deleteR2Object(r2Uri(o.key));
  return objects.length;
}
