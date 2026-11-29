import { budgetFor, type Env } from "../env";
import {
  handleCreateKey,
  handleCreateOwnerToken,
  handleRevokeOwnerToken,
  handleCreateWorkspace,
  handleDeleteCap,
  handleDeleteWebhook,
  handleGetUsage,
  handleGetWorkspace,
  handleListLeaks,
  handleListCaps,
  handlePutCap,
  handlePutProvider,
  handlePutWebhook,
  handleRevokeKey,
  type AdminDeps,
} from "./handlers";
import { AdminHttpError, errorResponse, isAuthorizedAdmin } from "./http";
import { parseProviderParam, validatePathParam } from "./validation";

interface RouteEntry {
  pattern: RegExp;
  methods: Record<
    string,
    (
      match: RegExpExecArray,
      request: Request,
      url: URL,
      env: Env,
      deps: AdminDeps,
    ) => Promise<Response>
  >;
}

const ROUTES: RouteEntry[] = [
  {
    pattern: /^\/admin\/v1\/workspaces$/,
    methods: {
      POST: (_m, req, _url, env) => handleCreateWorkspace(req, env),
    },
  },
  {
    pattern: /^\/admin\/v1\/workspaces\/([^/]+)$/,
    methods: {
      GET: (m, _req, _url, env) =>
        handleGetWorkspace(validatePathParam(m[1] ?? "", "invalid_workspace_id"), env),
    },
  },
  {
    pattern: /^\/admin\/v1\/workspaces\/([^/]+)\/keys$/,
    methods: {
      POST: (m, req, _url, env) =>
        handleCreateKey(validatePathParam(m[1] ?? "", "invalid_workspace_id"), req, env),
    },
  },
  {
    pattern: /^\/admin\/v1\/keys\/([^/]+)\/revoke$/,
    methods: {
      POST: (m, _req, _url, env) =>
        handleRevokeKey(validatePathParam(m[1] ?? "", "invalid_key_id"), env),
    },
  },
  {
    pattern: /^\/admin\/v1\/workspaces\/([^/]+)\/providers\/([^/]+)$/,
    methods: {
      PUT: (m, req, _url, env) =>
        handlePutProvider(
          validatePathParam(m[1] ?? "", "invalid_workspace_id"),
          parseProviderParam(m[2] ?? ""),
          req,
          env,
        ),
    },
  },
  {
    pattern: /^\/admin\/v1\/workspaces\/([^/]+)\/webhook$/,
    methods: {
      PUT: (m, req, _url, env) =>
        handlePutWebhook(validatePathParam(m[1] ?? "", "invalid_workspace_id"), req, env),
      DELETE: (m, _req, _url, env) =>
        handleDeleteWebhook(validatePathParam(m[1] ?? "", "invalid_workspace_id"), env),
    },
  },
  {
    pattern: /^\/admin\/v1\/workspaces\/([^/]+)\/caps$/,
    methods: {
      GET: (m, _req, _url, env, deps) =>
        handleListCaps(validatePathParam(m[1] ?? "", "invalid_workspace_id"), env, deps),
      PUT: (m, req, _url, env, deps) =>
        handlePutCap(validatePathParam(m[1] ?? "", "invalid_workspace_id"), req, env, deps),
    },
  },
  {
    pattern: /^\/admin\/v1\/workspaces\/([^/]+)\/caps\/([^/]+)$/,
    methods: {
      DELETE: (m, _req, _url, env, deps) =>
        handleDeleteCap(
          validatePathParam(m[1] ?? "", "invalid_workspace_id"),
          validatePathParam(m[2] ?? "", "invalid_cap_id"),
          env,
          deps,
        ),
    },
  },
  {
    pattern: /^\/admin\/v1\/workspaces\/([^/]+)\/usage$/,
    methods: {
      GET: (m, _req, url, env) =>
        handleGetUsage(validatePathParam(m[1] ?? "", "invalid_workspace_id"), url, env),
    },
  },
  {
    pattern: /^\/admin\/v1\/workspaces\/([^/]+)\/leaks$/,
    methods: {
      GET: (m, _req, _url, env) =>
        handleListLeaks(validatePathParam(m[1] ?? "", "invalid_workspace_id"), env),
    },
  },
  {
    pattern: /^\/admin\/v1\/workspaces\/([^/]+)\/owner-tokens$/,
    methods: {
      POST: (m, req, _url, env) =>
        handleCreateOwnerToken(validatePathParam(m[1] ?? "", "invalid_workspace_id"), req, env),
    },
  },
  {
    pattern: /^\/admin\/v1\/owner-tokens\/([^/]+)\/revoke$/,
    methods: {
      POST: (m, _req, _url, env) =>
        handleRevokeOwnerToken(validatePathParam(m[1] ?? "", "invalid_token_id"), env),
    },
  },
];

export type { AdminDeps };

export async function handleAdmin(
  request: Request,
  env: Env,
  _ctx: ExecutionContext,
  deps: AdminDeps = { budget: (id) => budgetFor(env, id) },
): Promise<Response> {
  if (!isAuthorizedAdmin(request, env)) {
    return errorResponse(401, "unauthorized");
  }

  const url = new URL(request.url);
  const method = request.method.toUpperCase();

  try {
    for (const route of ROUTES) {
      const match = route.pattern.exec(url.pathname);
      if (!match) continue;

      const handler = route.methods[method];
      if (!handler) {
        return errorResponse(405, "method_not_allowed", {
          allow: Object.keys(route.methods).join(", "),
        });
      }

      return await handler(match, request, url, env, deps);
    }

    return errorResponse(404, "not_found");
  } catch (err) {
    if (err instanceof AdminHttpError) {
      return errorResponse(err.status, err.code, err.headers);
    }
    return errorResponse(500, "internal_error");
  }
}
