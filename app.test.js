const test = require("node:test");
const assert = require("node:assert/strict");
const { parseGedcom, displayName, dateLabel, parentsOf, ancestorRows, countPeople, ancestorRelationship, personDetails, RootHistory, sampleGedcom } = require("./app.js");

test("parses people, dates, family links and missing ancestors", () => {
  const tree = parseGedcom("\uFEFF0 HEAD\r\n0 @I1@ INDI\r\n1 NAME Jo /Smith/\r\n1 BIRT\r\n2 DATE ABT 1901\r\n1 FAMC @F1@\r\n0 @I2@ INDI\r\n1 NAME Pat /Smith/\r\n0 @F1@ FAM\r\n1 HUSB @I2@\r\n1 CHIL @I1@\r\n0 TRLR");
  const rows = ancestorRows(tree, "@I1@", 3);
  assert.equal(displayName(rows[0][0]), "Jo Smith");
  assert.equal(dateLabel(rows[0][0]), "1901 – ");
  assert.equal(displayName(rows[1][0]), "Pat Smith");
  assert.equal(rows[1][1], null);
  assert.deepEqual(rows[2], [null, null, null, null]);
});

test("links children listed only in a family and handles continued names", () => {
  const tree = parseGedcom("0 @C@ INDI\n1 NAME Alex /Long\n2 CONC name/\n0 @P@ INDI\n1 NAME Parent /Person/\n0 @F@ FAM\n1 WIFE @P@\n1 CHIL @C@");
  assert.equal(displayName(tree.people.get("@C@")), "Alex Longname");
  assert.equal(ancestorRows(tree, "@C@", 2)[1][1].id, "@P@");
});

test("keeps full event dates and places, including continued place names", () => {
  const tree = parseGedcom("0 @I@ INDI\n1 NAME Jo /Smith/\n1 BIRT\n2 DATE ABT 12 MAR 1901\n2 PLAC New York,\n3 CONT United States\n1 DEAT\n2 DATE 8 JUN 1980\n2 PLAC Boston\n2 NOTE ignored\n3 CONT not part of the place");
  const person = tree.people.get("@I@");
  assert.equal(person.birth, "ABT 12 MAR 1901");
  assert.equal(person.birthPlace, "New York, United States");
  assert.equal(person.death, "8 JUN 1980");
  assert.equal(person.deathPlace, "Boston");
});

test("rejects files without people and sample has five populated generations", () => {
  assert.throws(() => parseGedcom("0 HEAD\n0 TRLR"), /No people found/);
  const tree = parseGedcom(sampleGedcom());
  assert.equal(ancestorRows(tree, "@I0@", 5).flat().filter(Boolean).length, 31);
});

test("builds all eight generations, including empty ancestor slots", () => {
  const rows = ancestorRows(parseGedcom(sampleGedcom()), "@I0@", 8);
  assert.equal(rows.length, 8);
  assert.equal(rows[7].length, 128);
  assert.equal(rows.flat().length, 255);
  assert.equal(rows.flat().filter(Boolean).length, 31);
});

test("detects known parents beyond the outer ring, but not missing references", () => {
  const tree = parseGedcom(sampleGedcom());
  assert.equal(ancestorRows(tree, "@I0@", 4).at(-1).filter(person => parentsOf(tree, person).some(Boolean)).length, 8);
  assert.equal(ancestorRows(tree, "@I0@", 5).at(-1).filter(person => parentsOf(tree, person).some(Boolean)).length, 0);
  const incomplete = parseGedcom("0 @I@ INDI\n1 NAME Jo /Smith/\n1 FAMC @F@\n0 @F@ FAM\n1 HUSB @MISSING@");
  assert.deepEqual(parentsOf(incomplete, incomplete.people.get("@I@")), [null, null]);
  assert.deepEqual(parentsOf(incomplete, null), [null, null]);
});

test("counts distinct people in the displayed chart", () => {
  const person = { id: "@I1@" };
  assert.equal(countPeople([[person], [person, null], [{ id: "@I2@" }, null]]), 2);
});

test("collects available individual and family details, notes and source citations", () => {
  const tree = parseGedcom([
    "0 @I1@ INDI", "1 NAME Jo /Smith/", "1 SEX F", "1 BIRT", "2 SOUR @S1@", "3 PAGE p. 3", "2 DATE 12 MAR 1901", "2 PLAC York",
    "1 OCCU Teacher", "2 DATE 1930", "2 PLAC Leeds", "1 OCCU Writer", "1 RESI", "2 PLAC London",
    "1 BURI", "2 DATE 1980", "2 PLAC York", "1 FAMC @P@", "1 FAMS @F@",
    "1 NOTE First line", "2 CONT Second line", "1 NOTE @N1@", "1 SOUR Local register",
    "0 @I2@ INDI", "1 NAME Pat /Smith/", "0 @I3@ INDI", "1 NAME Alex /Smith/", "0 @I4@ INDI", "1 NAME Robin /Jones/",
    "0 @P@ FAM", "1 HUSB @I4@", "1 CHIL @I1@",
    "0 @F@ FAM", "1 HUSB @I2@", "1 WIFE @I1@", "1 CHIL @I3@", "1 MARR", "2 DATE 1920", "2 PLAC York",
    "0 @N1@ NOTE Shared note", "1 CONT continued",
    "0 @S1@ SOUR", "1 TITL Birth register", "1 AUTH Archive"
  ].join("\n"));
  const details = Object.fromEntries(personDetails(tree, tree.people.get("@I1@")).map(({ label, text }) => [label, text]));
  assert.deepEqual(details, {
    Born: "12 MAR 1901 · York",
    Sex: "Female",
    Occupation: "Teacher · 1930 · Leeds\nWriter",
    Residence: "London",
    Burial: "1980 · York",
    Parents: "Robin Jones",
    Partners: "Pat Smith",
    Children: "Alex Smith",
    Marriage: "1920 · York",
    Notes: "First line\nSecond line\nShared note\ncontinued",
    Sources: "Birth register · Archive · p. 3\nLocal register"
  });
  assert.equal(tree.people.get("@I1@").birth, "12 MAR 1901");
});

test("does not display absent details and infers spouse families from family records", () => {
  const tree = parseGedcom("0 @I1@ INDI\n1 NAME Jo /Smith/\n0 @I2@ INDI\n1 NAME Pat /Jones/\n0 @F@ FAM\n1 HUSB @I1@\n1 WIFE @I2@");
  assert.deepEqual(personDetails(tree, tree.people.get("@I1@")), [{ label: "Partners", text: "Pat Jones" }]);
  const alone = parseGedcom("0 @I@ INDI\n1 NAME Alone");
  assert.deepEqual(personDetails(alone, alone.people.get("@I@")), []);
});

test("describes each ancestor position relative to the selected root", () => {
  assert.equal(ancestorRelationship(0, 0), "Starting person");
  assert.equal(ancestorRelationship(1, 0), "Father");
  assert.equal(ancestorRelationship(1, 1), "Mother");
  assert.equal(ancestorRelationship(2, 2), "Maternal grandfather · Mother's father");
  assert.equal(ancestorRelationship(3, 2), "Paternal great-grandfather · Father's mother's father");
  assert.equal(ancestorRelationship(4, 15), "Maternal 2nd great-grandmother · Mother's mother's mother's mother");
  assert.equal(ancestorRelationship(7, 0), "Paternal 5th great-grandfather · Father's father's father's father's father's father's father");
});

test("navigates root history and clears the forward path after a new selection", () => {
  const history = new RootHistory("a");
  assert.equal(history.canGoBack, false);
  assert.equal(history.canGoForward, false);
  history.visit("b");
  history.visit("c");
  history.visit("c");
  assert.equal(history.back(), "b");
  assert.equal(history.back(), "a");
  assert.equal(history.back(), "a");
  assert.equal(history.forward(), "b");
  history.visit("d");
  assert.equal(history.canGoForward, false);
  assert.equal(history.back(), "b");
  assert.equal(history.forward(), "d");
  assert.equal(history.forward(), "d");
});
