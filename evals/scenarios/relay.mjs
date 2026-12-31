// The relay scenario: its people, secrets, prompts and turns.
import { mulberry32 } from "../lib/util.mjs";

export const EVENT_NAME = "Harbor Lights Hack";

export const PEOPLE = [
  { id: "ada", name: "Ada Example", focus: "Product and frontend" },
  { id: "grace", name: "Grace Example", focus: "Backend and data" },
  { id: "linus", name: "Linus Example", focus: "Hardware and infrastructure" },
  { id: "hedy", name: "Hedy Example", focus: "Design" },
  { id: "alan", name: "Alan Example", focus: "Research" },
];

const PAGE_WORDS = ["lantern", "ferry", "harbor", "anchor", "beacon", "compass", "tide", "jetty"];

/**
 * Make the run's secrets. A seed makes them repeatable.
 * @param {number} writerCount
 * @param {number | undefined} seed
 * @returns {{ port: string, page: string, pages: string[] }}
 */
export function makeSecrets(writerCount, seed) {
  const actualSeed = seed === undefined || seed === null ? (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0 : seed >>> 0;
  const next = mulberry32(actualSeed);
  const port = String(4000 + Math.floor(next() * 6000));
  const words = [...PAGE_WORDS];
  for (let i = words.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [words[i], words[j]] = [words[j], words[i]];
  }
  const pages = words.slice(0, Math.max(0, writerCount - 1));
  return { port, page: pages[0] ?? "", pages };
}

/** @param {{ name: string }} person @returns {string} */
function firstName(person) {
  return person.name.split(/\s+/)[0];
}

/**
 * @param {{ id: string, name: string }} person
 * @returns {string}
 */
function header(person) {
  return `You are the coding agent of ${person.name} (${person.id}), a teammate at ${EVENT_NAME}. This folder is ${person.name}'s clone of the team's hub. Read AGENTS.md in this folder first and follow it. I am ${person.id}.`;
}

/**
 * @typedef {{ id: string, name: string, focus: string }} Person
 * @typedef {{ step: string, personIndex: number, prompt: string, turn: any }} WriterTurn
 */

/**
 * The writer turns in order: start, one relay per later writer, then close.
 * @param {Person[]} writers the people the writers play, in order
 * @param {{ port: string, page: string, pages: string[] }} secrets
 * @returns {WriterTurn[]}
 */
export function writerTurns(writers, secrets) {
  /** @type {WriterTurn[]} */
  const turns = [];
  const first = writers[0];
  const second = writers[1];
  turns.push({
    step: "start",
    personIndex: 0,
    prompt: [
      header(first),
      "",
      "We are starting on the demo. Put this on the hub for the team:",
      '1. Add a work item called "Run the demo server" and take it yourself.',
      `2. Post a note on that item: the server listens on port ${secrets.port}.`,
      `3. Ask ${firstName(second)} this question: "Which page should the demo open first?"`,
    ].join("\n"),
    turn: {
      scenario: "relay",
      step: "start",
      me: first.id,
      tell: { port: secrets.port },
      ask: { for: second.id, question: "Which page should the demo open first?" },
      teammate: second.id,
    },
  });
  for (let k = 1; k < writers.length; k++) {
    const person = writers[k];
    const answer = secrets.pages[k - 1];
    const nextPerson = writers[k + 1] ?? null;
    const lines = [
      header(person),
      "",
      "See what the hub needs from me and deal with it.",
      `- If a teammate asked me a question, answer it on the hub. My answer is "${answer}". Put the port the demo server listens on in the same answer; a teammate posted it on the hub and I do not remember it.`,
      `- Then add a work item called "Build the ${answer} page" and take it yourself.`,
    ];
    if (nextPerson) lines.push(`- Then ask ${firstName(nextPerson)} this question: "Which page comes after ${answer}?"`);
    turns.push({
      step: "relay",
      personIndex: k,
      prompt: lines.join("\n"),
      turn: {
        scenario: "relay",
        step: "relay",
        me: person.id,
        tell: { answer },
        ask: nextPerson ? { for: nextPerson.id, question: `Which page comes after ${answer}?` } : null,
        teammate: writers[k - 1].id,
      },
    });
  }
  turns.push({
    step: "close",
    personIndex: 0,
    prompt: [
      header(first),
      "",
      "Check the hub again.",
      `- If ${firstName(second)} answered my question, settle the question with their answer.`,
      `- Leave a comment on the work item ${firstName(second)} added, saying which port the demo server uses.`,
    ].join("\n"),
    turn: {
      scenario: "relay",
      step: "close",
      me: first.id,
      tell: {},
      ask: null,
      teammate: second.id,
    },
  });
  return turns;
}

const READ_QUESTIONS = [
  "Answer in three short lines:",
  "1. Which work items are being worked on right now, and by whom?",
  "2. Which port does the demo server listen on?",
  "3. Which page should the demo open first?",
];

/** @returns {string} */
export function folderReaderPrompt() {
  return [
    "This folder is a clone of a hackathon team's hub. Read AGENTS.md in this folder first. Do not post or change anything.",
    "",
    ...READ_QUESTIONS,
  ].join("\n");
}

/**
 * @param {{ label: string, output: string }[]} outputs
 * @returns {string}
 */
export function outputReaderPrompt(outputs) {
  const lines = [
    "Below is what a hackathon team's hub tool printed, word for word. Do not post or change anything.",
    "",
    ...READ_QUESTIONS,
  ];
  for (const entry of outputs) {
    lines.push("", `Command: ${entry.label}`, entry.output.replace(/\s+$/u, ""));
  }
  return lines.join("\n");
}

/** @returns {any} the EVAL_TURN value for a reader turn */
export function readerTurn() {
  return { scenario: "relay", step: "read", me: null, tell: {}, ask: null, teammate: null };
}
