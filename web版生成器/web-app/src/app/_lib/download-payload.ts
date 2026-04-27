"use client";

export type DownloadPayload = {
  fileName: string;
  blobUrl: string;
};

export type CachedDownloadPayload = {
  fileName: string;
  blob: Blob;
};

export async function createDownloadPayloadFromResponse(response: Response, fallbackFileName: string): Promise<DownloadPayload> {
  const { payload } = await createDownloadPayloadAndCacheFromResponse(response, fallbackFileName);
  return payload;
}

export async function createDownloadPayloadAndCacheFromResponse(
  response: Response,
  fallbackFileName: string
): Promise<{ payload: DownloadPayload; cached: CachedDownloadPayload }> {
  const blob = await response.blob();
  const fileName = outputFileNameFromResponse(response, fallbackFileName);
  return {
    payload: {
      fileName,
      blobUrl: URL.createObjectURL(blob)
    },
    cached: {
      fileName,
      blob
    }
  };
}

export function createDownloadPayloadFromCache(cached: CachedDownloadPayload): DownloadPayload {
  return {
    fileName: cached.fileName,
    blobUrl: URL.createObjectURL(cached.blob)
  };
}

export function createDownloadPayloadAndCacheFromBase64(
  base64: string,
  fileName: string,
  mimeType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
): { payload: DownloadPayload; cached: CachedDownloadPayload } {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  const blob = new Blob([bytes], { type: mimeType });
  return {
    payload: {
      fileName,
      blobUrl: URL.createObjectURL(blob)
    },
    cached: {
      fileName,
      blob
    }
  };
}

export function outputFileNameFromResponse(response: Response, fallback: string): string {
  const encodedName = response.headers.get("X-Output-Filename");
  if (!encodedName) return fallback;

  try {
    return decodeURIComponent(encodedName);
  } catch {
    return encodedName;
  }
}

export function parseJsonHeader<T>(response: Response, headerName: string): T | null {
  const encodedValue = readEncodedJsonHeader(response, headerName);
  if (!encodedValue) return null;

  try {
    return JSON.parse(decodeURIComponent(encodedValue)) as T;
  } catch {
    return null;
  }
}

function readEncodedJsonHeader(response: Response, headerName: string): string | null {
  const chunkCountRaw = response.headers.get(`${headerName}-Chunk-Count`);
  const chunkCount = chunkCountRaw ? Number(chunkCountRaw) : 0;
  if (Number.isInteger(chunkCount) && chunkCount > 0) {
    let value = "";
    for (let index = 0; index < chunkCount; index += 1) {
      const chunk = response.headers.get(`${headerName}-Chunk-${index}`);
      if (!chunk) return null;
      value += chunk;
    }
    return value;
  }

  return response.headers.get(headerName);
}

export function downloadPayload(payload: DownloadPayload): void {
  const anchor = document.createElement("a");
  anchor.href = payload.blobUrl;
  anchor.download = payload.fileName;
  anchor.click();
}

export function revokeDownloadPayload(payload: DownloadPayload | null | undefined): void {
  if (payload?.blobUrl) URL.revokeObjectURL(payload.blobUrl);
}
