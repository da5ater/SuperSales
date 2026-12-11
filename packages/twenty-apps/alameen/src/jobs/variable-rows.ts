// Which DealVariable and CallVariable rows the tabs and counts show (B12). Twenty's trash does not cascade to the
// rows of a trashed deal, call or variable, so a row is shown unless a side it links is no longer live; a side it
// does not link yet (Add New saves the row before the variable is picked) hides nothing.
export type VariableRow = { id: string; sideId: string | null; variableId: string | null; shown: boolean };

export const planVariableRows = (rows: readonly VariableRow[], liveSides: ReadonlySet<string>, liveVariables: ReadonlySet<string>) =>
  rows.flatMap((row) => {
    const shown = (row.sideId === null || liveSides.has(row.sideId)) && (row.variableId === null || liveVariables.has(row.variableId));
    return shown === row.shown ? [] : [{ id: row.id, value: shown }];
  });
