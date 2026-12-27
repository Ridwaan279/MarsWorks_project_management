import { describe, expect, it } from "vitest";
import { stillToAsk, withBlanks, type Asked } from "./ask";

const all = { title: "gave it", description: "gave it", people: "gave it", due_date: "gave it" } as const;
const task = (over: Partial<Asked> = {}): Asked => ({
  title: "Order bearings", description: "Two sets", people: ["Kai"], due_date: "2027-01-08", person_said: all, ...over,
});

describe("asking before a task is made", () => {
  it("asks nothing when the person gave everything", () => {
    expect(stillToAsk(task())).toBeNull();
  });

  it("asks for each thing nobody asked about, together", () => {
    const text = stillToAsk(task({
      person_said: { title: "not asked yet", description: "not asked yet", people: "not asked yet", due_date: "not asked yet" },
    }))!;
    expect(text).toMatch(/^Not saved yet\./);
    expect(text.match(/^- [^:]+/gm)).toEqual(["- Title", "- Description", "- Assigned to", "- Due date"]);
    expect(text).toContain('You may suggest "Order bearings"');
    expect(text).toContain("anything except the title");
  });

  it("asks only for what is missing", () => {
    const text = stillToAsk(task({ due_date: undefined, person_said: { ...all, due_date: "not asked yet" } }))!;
    expect(text.match(/^- [^:]+/gm)).toEqual(["- Due date"]);
  });

  it("doesn't take \"gave it\" for something that isn't there", () => {
    const text = stillToAsk(task({ title: " ", description: " ", people: [""], due_date: undefined }))!;
    expect(text.match(/^- /gm)).toHaveLength(4);
  });

  it("takes leave blank for an answer, and leaves it blank whatever the app wrote", () => {
    const said = { title: "gave it", description: "leave blank", people: "leave blank", due_date: "leave blank" } as const;
    expect(stillToAsk(task({ person_said: said }))).toBeNull();
    expect(stillToAsk({ title: "Order bearings", person_said: said })).toBeNull();
    expect(withBlanks(task({ person_said: said }))).toMatchObject({ title: "Order bearings", description: undefined, people: undefined, due_date: undefined });
    expect(withBlanks(task())).toEqual(task());
  });

  it("asks which sub-team only when that isn't known", () => {
    const said = { ...all, people: "not asked yet" } as const;
    expect(stillToAsk(task({ person_said: said }))).toContain("which sub-team");
    expect(stillToAsk(task({ person_said: said, sub_team: "Software" }))).not.toContain("which sub-team");
  });
});
