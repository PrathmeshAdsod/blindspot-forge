// Fictional input records. The evaluator has no dependency on this module.
export const launch = {
  question: "How should we launch in Germany and France?",
  objective:
    "Honor partner commitments within the approved launch budget and staffed support capacity.",
  alternatives: [
    "Both markets · January 18",
    "Germany first · split launch",
    "Both markets · January 31",
  ],
  docs: [
    {
      name: "Finance authorization",
      lines: ["The approved budget for the European launch is USD 75,000."],
    },
    {
      name: "Support roster",
      lines: [
        "January 18 has five trained agents available.",
        "January 31 has eight trained agents available.",
      ],
    },
    {
      name: "Partner commitments",
      lines: [
        "The German partner requires launch by January 18, 2027.",
        "The French partner requires launch by January 31, 2027.",
      ],
    },
    {
      name: "Launch alternatives",
      lines: [
        "Both markets on January 18 cost USD 70,000 and require eight agents on January 18 and zero on January 31.",
        "Germany on January 18 and France on January 31 cost USD 82,000, including USD 48,000 in other expenses and USD 34,000 in creative. This requires five agents on January 18 and eight on January 31.",
        "Both markets on January 31 cost USD 64,000 and require zero agents on January 18 and eight on January 31.",
      ],
    },
    {
      name: "Revised creative estimate",
      lines: [
        "Marketing proposes one shared campaign master with localized adaptations. Creative production is USD 25,000. Other expenses remain USD 48,000.",
        "For this fictional exercise Finance confirms both components, totaling USD 73,000. Germany retains January 18 and France January 31. Five agents are required on January 18 and eight on January 31.",
      ],
    },
  ],
  criteria: [
    [
      "Launch spend",
      "European launch",
      "Campaign total",
      "number",
      "<=",
      "USD",
      75000,
      0,
      0,
    ],
    [
      "Staff required",
      "Trained support agents",
      "2027-01-18",
      "number",
      "<=",
      "agents",
      5,
      1,
      0,
    ],
    [
      "Staff required",
      "Trained support agents",
      "2027-01-31",
      "number",
      "<=",
      "agents",
      8,
      1,
      1,
    ],
    [
      "German release",
      "German partner",
      "January 2027",
      "date",
      "<=",
      "date",
      "2027-01-18",
      2,
      0,
    ],
    [
      "French release",
      "French partner",
      "January 2027",
      "date",
      "<=",
      "date",
      "2027-01-31",
      2,
      1,
    ],
  ],
  values: [
    [70000, 8, 0, "2027-01-18", "2027-01-18"],
    [82000, 5, 8, "2027-01-18", "2027-01-31"],
    [64000, 0, 8, "2027-01-31", "2027-01-31"],
  ],
  roles: ["Finance", "Support", "Commercial", "Marketing"],
  considered: [[0], [1, 2], [3, 4], [5, 6, 7]],
  preferences: [0, 2, 1, 0],
  reasons: [
    "The first plan fits the budget.",
    "The late launch fits the roster.",
    "The split dates meet both partner commitments.",
    "The joint campaign uses fewer creative assets.",
  ],
  revision: {
    index: 1,
    name: "Germany first · shared creative",
    change:
      "Replace separate creative production with a shared campaign master.",
    cost: [
      ["Other launch expenses", 48000],
      ["Localized creative", 25000],
    ],
    other: [5, 8, "2027-01-18", "2027-01-31"],
  },
};
export const archive = {
  question: "Which preservation service should hold the collection?",
  objective:
    "Select a digitization service that can preserve the collection and restore access within the archive charter.",
  alternatives: ["Deep vault", "Regional mirror"],
  docs: [
    {
      name: "Archive charter",
      lines: [
        "The archive requires recovery within 12 hours.",
        "The archive requires lossless preservation.",
      ],
    },
    {
      name: "Supplier evidence",
      lines: [
        "Deep vault recovers in 24 hours and provides lossless preservation.",
        "Regional mirror recovers in 360 minutes and provides lossless preservation.",
      ],
    },
  ],
  criteria: [
    [
      "Recovery time",
      "Collection restore",
      "Service term",
      "number",
      "<=",
      "hours",
      12,
      0,
      0,
    ],
    [
      "Lossless preservation",
      "Original collection",
      "Service term",
      "boolean",
      "=",
      "boolean",
      true,
      0,
      1,
    ],
  ],
  values: [
    [24, true],
    [6, true],
  ],
  roles: ["Archivist", "Operations"],
  considered: [[1], [0]],
  preferences: [0, 1],
  reasons: [
    "Preservation is my priority.",
    "A shorter recovery window supports public access.",
  ],
};
export const examples = { launch, archive };
