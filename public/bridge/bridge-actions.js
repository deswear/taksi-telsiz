// Actions TaksiTelsiz shares with Open Agentic Web peers: one read, and one write that the visitor confirms in a window here.
import { requestDrillUnit } from "./write-window.js";

class FleetBridgeActions {
  static registerActions(actions) {
    actions.register(requestDrillUnit);
    actions.register({
      name: "get_fleet_availability",
      description: "Read live simulated TaksiTelsiz Istanbul vehicle availability (DURAKTAYIM / BOS / DOLU), plates, and coordinates from GET /api/state. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: ["https://afet-telsiz-adk-382722681382.europe-west1.run.app"],
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: async () => {
        const res = await fetch("/api/state");
        if (!res.ok) {
          return { ok: false, reason: `HTTP ${res.status}` };
        }
        const state = await res.json();
        const drivers = Array.isArray(state.drivers) ? state.drivers : [];
        const available = drivers.filter((d) => d.status === "DURAKTAYIM" || d.status === "BOS");
        return {
          ok: true,
          service: "taksi-telsiz",
          mode: "simulated-read-only",
          totalDrivers: drivers.length,
          availableCount: available.length,
          availableVehicles: available.map((d) => ({
            id: d.id,
            plate: d.plate,
            driver: d.name,
            status: d.status,
            lat: d.lat,
            lng: d.lng,
            queueSeq: d.queueSeq,
          })),
        };
      },
    });
  }
}

export const registerActions = FleetBridgeActions.registerActions;
