import {structuredDatabase} from './structured-state.js';
import {marketReportMcp} from './market-report-mcp';
import {cashReportAsset} from './cash-report-assets.js';
import {lineRoute} from "./line";
import { central } from "./central";
import handler from "vinext/server/fetch-handler";
import { runWithConnectorBinding } from "../lib/connector-context";
import type { ConnectorBinding } from "../lib/connector-contract.mjs";

const worker = {
  fetch(request: Request, env: Cloudflare.Env, ctx: ExecutionContext<{ CONNECTORS?: ConnectorBinding }>) {
    env={...env,DB:structuredDatabase(env.DB)};
    return (async()=>{const marketResponse=await marketReportMcp(request,env);if(marketResponse)return marketResponse;const imageResponse=await cashReportAsset(request,env);if(imageResponse)return imageResponse;const lineResponse=await lineRoute(request,env);if(lineResponse)return lineResponse;const response=await central(request,env,ctx);if(response)return response;return original();})();
    function original(){let binding = ctx.props?.CONNECTORS;
    // Local preview emulates the same request-scoped capability. This branch and
    // the auxiliary service binding are absent from production builds.
    if (import.meta.env.DEV && !binding && env.CONNECTORS) {
      const preview = env.CONNECTORS;
      const expiresAt = Date.now() + 60_000;
      binding = {
        async getContext() {
          if (Date.now() >= expiresAt) return { status: "request_context_expired" };
          return preview.getContext?.() ?? { status: "binding_unavailable" };
        },
        async invoke(connectorId, actionName, args) {
          if (Date.now() >= expiresAt) {
            return { status: "request_context_expired", message: "This request has expired. Please try again." };
          }
          return preview.invoke(connectorId, actionName, args);
        },
      };
    }
    return runWithConnectorBinding(binding, () => handler.fetch(request, env, ctx));
    }
  },
};

export default worker;
