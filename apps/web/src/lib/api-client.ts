const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

type RequestOptions = Omit<RequestInit, "body"> & {
  body?: unknown;
  retryOnAuthError?: boolean;
  timeoutMs?: number;
};

const isFormData = (value: unknown): value is FormData => {
  return typeof FormData !== "undefined" && value instanceof FormData;
};

const buildRequestBody = (body: unknown): BodyInit | undefined => {
  if (body === undefined || body === null) {
    return undefined;
  }

  if (
    typeof body === "string" ||
    body instanceof Blob ||
    body instanceof URLSearchParams ||
    isFormData(body)
  ) {
    return body;
  }

  return JSON.stringify(body);
};

export const buildApiUrl = (path: string): string => `${API_URL}/api/v1${path}`;

const withTimeout = async <T>(promise: Promise<T>, timeoutMs: number): Promise<T> => {
  return await new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("Request timeout"));
    }, timeoutMs);

    promise
      .then((result) => {
        clearTimeout(timer);
        resolve(result);
      })
      .catch((error) => {
        clearTimeout(timer);
        reject(error);
      });
  });
};

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers = new Headers(options.headers ?? {});
  const requestBody = buildRequestBody(options.body);
  const timeoutMs = options.timeoutMs ?? 10_000;

  if (!headers.has("Content-Type") && requestBody !== undefined && !isFormData(options.body)) {
    headers.set("Content-Type", "application/json");
  }

  const response = await withTimeout(
    fetch(buildApiUrl(path), {
      credentials: "include",
      headers,
      ...options,
      body: requestBody
    }),
    timeoutMs
  );

  if (response.status === 401 && options.retryOnAuthError !== false && path !== "/auth/refresh") {
    const refreshed = await withTimeout(
      fetch(buildApiUrl("/auth/refresh"), {
        method: "POST",
        credentials: "include"
      }),
      timeoutMs
    );

    if (refreshed.ok) {
      return request<T>(path, { ...options, retryOnAuthError: false });
    }
  }

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const json = (await response.json()) as { message?: string };
      if (json?.message) {
        message = json.message;
      }
    } catch {
      // Intentionally ignored.
    }
    throw new Error(message);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export const apiClient = {
  get: <T>(path: string, options?: RequestOptions) =>
    request<T>(path, {
      method: "GET",
      ...options
    }),
  post: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    request<T>(path, {
      method: "POST",
      ...options,
      body
    }),
  patch: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    request<T>(path, {
      method: "PATCH",
      ...options,
      body
    }),
  delete: <T>(path: string, options?: RequestOptions) =>
    request<T>(path, {
      method: "DELETE",
      ...options
    })
};
