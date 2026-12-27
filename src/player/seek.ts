/** As in the page: pressing again and again, or holding, goes further. */
export const seekStep = (presses: number, base = 10) =>
  presses < 5
    ? base
    : Math.min(300, base * (presses < 12 ? 3 : presses < 24 ? 6 : 18));

export const seekSteps = [5, 10, 15, 30, 60];
