import { describe, expect, it } from "vitest";
import { matchNamed, matchPerson } from "./match";

const people = ["Jack Sutton", "Jack Hamer", "Ridwaan Joomun", "Kai Dolan", "Zoë O'Neill", "Ann Marie Lee"].map((name) => ({ id: name, name }));
const who = (text: string) => {
  const match = matchPerson(text, people);
  return match.ok ? match.value.name : match.options.map((p) => p.name);
};

describe("matchPerson", () => {
  it("finds someone by any of their name that is theirs alone", () => {
    expect(who("ridwaan joomun")).toBe("Ridwaan Joomun");
    expect(who("Kai")).toBe("Kai Dolan");
    expect(who("Dolan")).toBe("Kai Dolan");
    expect(who("Jack S")).toBe("Jack Sutton");
    expect(who("jack ham")).toBe("Jack Hamer");
    expect(who("zoe oneill")).toEqual([]);
    expect(who("Zoe O'Neill")).toBe("Zoë O'Neill");
    expect(who("Ann Lee")).toBe("Ann Marie Lee");
  });

  it("never picks between two people, or guesses at a near miss", () => {
    expect(who("Jack")).toEqual(["Jack Sutton", "Jack Hamer"]);
    expect(who("Ka")).toEqual([]);
    expect(who("Kia")).toEqual([]);
    expect(who("Kai Sutton")).toEqual([]);
    expect(who("  ")).toEqual([]);
  });
});

describe("matchNamed", () => {
  const teams = [
    { name: "Electronics", key: "ELE" },
    { name: "Chassis & Suspension", key: "CHS" },
    { name: "Chassis Testing", key: "CHT" },
  ];
  const team = (text: string) => {
    const match = matchNamed(text, teams);
    return match.ok ? match.value.name : match.options.length;
  };
  it("takes a name, a key, or part of a name that fits one", () => {
    expect(team("electronics")).toBe("Electronics");
    expect(team("chs")).toBe("Chassis & Suspension");
    expect(team("suspension")).toBe("Chassis & Suspension");
    expect(team("chassis")).toBe(2);
    expect(team("software")).toBe(0);
  });
});
