import { describe, expect, it } from "vitest";
import { compatibility } from "../src/lib/compatibility.js";

const blank = {
  prayerFrequency: null,
  dietaryHabits: null,
  location: null,
  age: null,
  languages: [] as string[],
  education: null,
};

describe("compatibility summary", () => {
  it("says nothing without a viewer or without shared detail", () => {
    expect(compatibility(null, blank)).toEqual({ reasons: [], toDiscuss: [] });
    expect(compatibility(blank, blank)).toEqual({ reasons: [], toDiscuss: [] });
  });

  it("never produces a score or percentage", () => {
    const result = compatibility({ ...blank, age: 30 }, { ...blank, age: 30 });
    expect(Object.keys(result).sort()).toEqual(["reasons", "toDiscuss"]);
  });

  it("lists what a full match shares, most significant first", () => {
    const person = {
      prayerFrequency: "Always",
      dietaryHabits: "Strictly Halal",
      location: "Cape Town, South Africa",
      age: 28,
      languages: ["English", "Arabic"],
      education: "Master's",
    };
    const result = compatibility(person, { ...person, age: 27, languages: ["arabic"] });
    expect(result.reasons).toEqual([
      "You both pray always",
      "You both keep strictly halal",
      "You are both in Cape Town",
      "You are close in age",
      "You both speak arabic",
      "You both studied to Master's level",
    ]);
    expect(result.toDiscuss).toEqual([]);
  });

  it("notes clear differences neutrally, and stays quiet about small ones", () => {
    const viewer = { ...blank, prayerFrequency: "Always", dietaryHabits: "Strictly Halal", location: "Durban, South Africa", age: 25 };
    const near = compatibility(viewer, {
      ...blank,
      prayerFrequency: "Usually",
      dietaryHabits: "Strictly Halal",
      location: "Cape Town, South Africa",
      age: 31,
    });
    expect(near).toEqual({ reasons: ["You both keep strictly halal", "You are both in South Africa"], toDiscuss: [] });

    const far = compatibility(viewer, {
      ...blank,
      prayerFrequency: "Rarely",
      dietaryHabits: "Flexible",
      location: "London, UK",
      age: 40,
    });
    expect(far.reasons).toEqual([]);
    expect(far.toDiscuss).toEqual([
      "Your prayer routines differ, which is worth talking about",
      "Your dietary practices differ",
      "You live in different countries, so talk about where you would settle",
      "There are 15 years between you",
    ]);
  });

  it("does not compare a detail the viewer has hidden", () => {
    const viewer = { ...blank, prayerFrequency: "Always", age: 30, hiddenFields: ["prayerFrequency"] };
    expect(compatibility(viewer, { ...blank, prayerFrequency: "Always", age: 30 })).toEqual({
      reasons: ["You are close in age"],
      toDiscuss: [],
    });
  });

  it("ignores values outside the known options instead of guessing", () => {
    const result = compatibility(
      { ...blank, prayerFrequency: "Always", dietaryHabits: "Halal" },
      { ...blank, prayerFrequency: "Five times daily", dietaryHabits: "Halal" },
    );
    expect(result).toEqual({ reasons: ["You both keep halal"], toDiscuss: [] });
  });
});
