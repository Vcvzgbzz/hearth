/** The holidays the console knows, by the names `holidays:` keeps them by. Imports nothing, so the page can read it too. */

export type Holiday = "new-year" | "valentine" | "st-patrick" | "easter" | "independence" | "halloween" | "thanksgiving" | "christmas";

/** In calendar order. */
export const HOLIDAYS: readonly Holiday[] = ["new-year", "valentine", "st-patrick", "easter", "independence", "halloween", "thanksgiving", "christmas"];
