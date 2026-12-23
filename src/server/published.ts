import type { ServerResponse } from "node:http";
import rawSeed from "../../config/kpis.json" with { type: "json" };
import type { HostRequest } from "./http.ts";
import { handlePublishedRequest } from "./runtime.ts";

function dispatch(request: HostRequest, nodeResponse?: ServerResponse): Promise<Response> {
  return handlePublishedRequest(request, nodeResponse, rawSeed);
}

export const GET = dispatch;
export const POST = dispatch;
export const PUT = dispatch;
export const DELETE = dispatch;
export const PATCH = dispatch;
export const HEAD = dispatch;

export default dispatch;
