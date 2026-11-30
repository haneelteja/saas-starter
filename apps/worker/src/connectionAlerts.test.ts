import { describe, expect, it } from "vitest";
import { partitionAlerts, type ConnectionState, type PendingAlert } from "./connectionAlerts";

const alert = (id: string, connection_id: string): PendingAlert => ({ id, org_id: "o1", connection_id });
const conn = (id: string, status: string): ConnectionState => ({ id, status, kind: "email", provider: "gmail", account_label: null, needs_reconnect_reason: null });

describe("partitionAlerts", () => {
  it("keeps alerts whose connection is still broken", () => {
    const { live, recovered } = partitionAlerts([alert("a1", "c1")], new Map([["c1", conn("c1", "needs_reconnect")]]));
    expect(live.map((l) => l.alert.id)).toEqual(["a1"]);
    expect(recovered).toEqual([]);
  });

  it("drops an alert whose connection was fixed before the email went out", () => {
    const { live, recovered } = partitionAlerts([alert("a1", "c1")], new Map([["c1", conn("c1", "connected")]]));
    expect(live).toEqual([]);
    expect(recovered.map((a) => a.id)).toEqual(["a1"]);
  });

  it("drops an alert whose connection was deleted or disconnected", () => {
    const { live, recovered } = partitionAlerts([alert("a1", "gone"), alert("a2", "c2")], new Map([["c2", conn("c2", "disconnected")]]));
    expect(live).toEqual([]);
    expect(recovered.map((a) => a.id)).toEqual(["a1", "a2"]);
  });

  it("handles a mix", () => {
    const states = new Map([
      ["c1", conn("c1", "needs_reconnect")],
      ["c2", conn("c2", "connected")],
    ]);
    const { live, recovered } = partitionAlerts([alert("a1", "c1"), alert("a2", "c2")], states);
    expect(live.map((l) => l.connection.id)).toEqual(["c1"]);
    expect(recovered.map((a) => a.id)).toEqual(["a2"]);
  });
});
