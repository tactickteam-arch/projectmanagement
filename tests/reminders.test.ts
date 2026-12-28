import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { reminderFor, reminderMessage } from "../src/lib/reminder-text";
import type { PendingFrom } from "../src/lib/responsibility";

// "Send reminder" (23 Dec 2026): who it goes to and what it says.

const pf = (p: Partial<PendingFrom>): PendingFrom => ({ stage: "work", names: ["Asha", "Ravi"], ids: ["u1", "u2"], team: "Interiors", teamKeys: ["INTERIORS"], note: "in progress", viaStep: null, since: null, text: "", ...p });

describe("Send reminder: who and what", () => {
  it("goes to everyone the step is pending with, except the sender", () => {
    assert.deepEqual(reminderFor(pf({}), "u1", "6·2 Furniture")?.to, ["Ravi"]);
    assert.deepEqual(reminderFor(pf({}), "other", "6·2 Furniture")?.to, ["Asha", "Ravi"]);
  });
  it("names the approval, the record or the earlier step it waits for", () => {
    assert.equal(reminderFor(pf({ stage: "approval", team: "RK" }), "x", "5 Key handover")?.what, "RK approval of 5 Key handover");
    assert.equal(reminderFor(pf({ stage: "record", note: "Token advance payment" }), "x", "3 Token advance")?.what, "Token advance payment (3 Token advance)");
    assert.equal(reminderFor(pf({ stage: "earlier", viaStep: "6·2 Furniture" }), "x", "6·3 Electrical")?.what, "6·2 Furniture, which 6·3 Electrical is waiting for");
  });
  it("nothing to remind about once the step is done", () => {
    assert.equal(reminderFor(null, "x", "1 Location filing"), null);
  });
});

describe("Send reminder: the alert text", () => {
  const base = { sender: "Manju", storeName: "Demo Store", storeCode: "SGM-KA-BLR-0001", stepLabel: "5 Key handover", what: "RK approval", daysLate: 0 };
  it("says who sent it, the store and what is waited for", () => {
    assert.equal(reminderMessage(base), "Reminder from Manju: Demo Store (SGM-KA-BLR-0001) is waiting on you for 5 Key handover (RK approval).");
  });
  it("adds how late it is and the note", () => {
    assert.equal(reminderMessage({ ...base, daysLate: 1 }), "Reminder from Manju: Demo Store (SGM-KA-BLR-0001) is waiting on you for 5 Key handover (RK approval). It is 1 day late.");
    assert.match(reminderMessage({ ...base, daysLate: 3, note: "By Friday" }), /It is 3 days late\. Note: "By Friday"$/);
  });
  it("does not repeat the earlier step's name", () => {
    const m = reminderMessage({ ...base, stepLabel: "6·2 Furniture", what: "6·3 Electrical is waiting for it" });
    assert.equal(m.split("6·2 Furniture").length - 1, 1);
  });
});
