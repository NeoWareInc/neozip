import { normalizeTokenServiceOrigin } from "./origin.js";
import { computeConnectionPhase, listReadyConnectionIds } from "./phase.js";
import {
  applyActiveConnectionToEnv,
  getActiveConnectionId,
  readConnectionPublic,
  selectConnection,
} from "./store.js";

export function promoteReadyActiveConnection(options?: {
  preferredTokenServiceOrigin?: string;
}): {
  promoted: boolean;
  connectionId: string | null;
  previousConnectionId: string | null;
  label: string | null;
} {
  if (computeConnectionPhase() === "ready") {
    const active = getActiveConnectionId();
    return {
      promoted: false,
      connectionId: active,
      previousConnectionId: null,
      label: active ? (readConnectionPublic(active)?.label ?? null) : null,
    };
  }

  const readyIds = listReadyConnectionIds();
  if (readyIds.length === 0) {
    return {
      promoted: false,
      connectionId: getActiveConnectionId(),
      previousConnectionId: null,
      label: null,
    };
  }

  let chosen = readyIds[0]!;
  const preferred = options?.preferredTokenServiceOrigin?.trim();
  if (preferred) {
    const normalized = normalizeTokenServiceOrigin(preferred);
    const match = readyIds.find((id) => {
      const meta = readConnectionPublic(id);
      return meta && normalizeTokenServiceOrigin(meta.tokenServiceOrigin) === normalized;
    });
    if (match) chosen = match;
  }

  const previous = getActiveConnectionId();
  if (previous === chosen) {
    const meta = readConnectionPublic(chosen);
    return {
      promoted: false,
      connectionId: chosen,
      previousConnectionId: previous,
      label: meta?.label ?? null,
    };
  }

  const meta = selectConnection(chosen);
  applyActiveConnectionToEnv();
  return {
    promoted: true,
    connectionId: chosen,
    previousConnectionId: previous,
    label: meta.label,
  };
}
