import { beforeEach, describe, expect, it } from "vitest";
import { ACTIVITY_LIMIT, unseenCount, useActivityStore } from "./activity-store";

describe("actividad reciente", () => {
  beforeEach(() => useActivityStore.setState({ entries: [], seenAt: 0 }));

  it("guarda lo más nuevo primero y descarta lo más viejo", () => {
    const { log } = useActivityStore.getState();
    for (let i = 0; i < ACTIVITY_LIMIT + 5; i += 1) log("agentDone", `agente ${i}`, `n${i}`);
    const { entries } = useActivityStore.getState();
    expect(entries).toHaveLength(ACTIVITY_LIMIT);
    expect(entries[0]?.label).toBe(`agente ${ACTIVITY_LIMIT + 4}`);
    expect(entries[0]?.nodeId).toBe(`n${ACTIVITY_LIMIT + 4}`);
  });

  it("cuenta como nuevo solo lo posterior a la última vez que se miró", () => {
    const store = useActivityStore.getState();
    store.log("commit", "lenz");
    expect(unseenCount(useActivityStore.getState())).toBe(1);
    useActivityStore.setState({ seenAt: Date.now() + 1 });
    expect(unseenCount(useActivityStore.getState())).toBe(0);
    useActivityStore.getState().clear();
    expect(useActivityStore.getState().entries).toEqual([]);
  });
});
