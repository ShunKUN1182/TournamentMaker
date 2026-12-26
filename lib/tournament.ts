export type TournamentFormat = "single" | "double";

export type Team = { id: string; name: string; seed: number };
export type MatchSection = "single" | "winners" | "losers" | "final";
export type Source =
  | { kind: "team"; teamId: string }
  | { kind: "winner" | "loser"; matchId: string };

export type Match = {
  id: string;
  section: MatchSection;
  round: number;
  index: number;
  label: string;
  a: Source | null;
  b: Source | null;
  winnerId: string | null;
  teamA: Team | null;
  teamB: Team | null;
  bye: boolean;
};

export type Tournament = {
  format: TournamentFormat;
  teams: Team[];
  matches: Match[];
};

const nextPowerOfTwo = (n: number) => 2 ** Math.ceil(Math.log2(n));

// Standard seed-line placement. For a full 8-team bracket this maps to
// [1, 8, 4, 5, 2, 7, 3, 6], the displayed matches pair adjacent slots.
function seedOrder(size: number): number[] {
  let order = [1, 2];
  while (order.length < size) {
    const nextSize = order.length * 2 + 1;
    order = order.flatMap((seed) => [seed, nextSize - seed]);
  }
  return order;
}

export function openingPosition(teamCount: number, seed: number): string {
  const size = nextPowerOfTwo(teamCount);
  const order = teamCount === size ? Array.from({ length: size }, (_, index) => index + 1) : seedOrder(size);
  const slot = order.indexOf(seed);
  return "第" + (Math.floor(slot / 2) + 1) + "試合・" + (slot % 2 === 0 ? "上段" : "下段");
}

function makeMatch(
  id: string,
  section: MatchSection,
  round: number,
  index: number,
  a: Source | null,
  b: Source | null,
): Match {
  return {
    id,
    section,
    round,
    index,
    label: `試合 ${index + 1}`,
    a,
    b,
    winnerId: null,
    teamA: null,
    teamB: null,
    bye: false,
  };
}

export function createTournament(names: string[], format: TournamentFormat): Tournament {
  const teams = names.map((name, i) => ({ id: `team-${i + 1}`, name: name.trim(), seed: i + 1 }));
  const size = nextPowerOfTwo(teams.length);
  const bySeed = new Map(teams.map((team) => [team.seed, team]));
  // Preserve the requested adjacent input order when every slot is occupied.
  // With BYEs, use standard seed lines so high seeds receive evenly spaced byes.
  const slots = (teams.length === size
    ? Array.from({ length: size }, (_, index) => index + 1)
    : seedOrder(size)
  ).map((seed) => bySeed.get(seed) ?? null);
  const matches: Match[] = [];
  const winnersRounds: Match[][] = [];

  for (let round = 0, count = size / 2; count >= 1; round += 1, count /= 2) {
    const current: Match[] = [];
    for (let index = 0; index < count; index += 1) {
      const a = round === 0
        ? (slots[index * 2] ? { kind: "team" as const, teamId: slots[index * 2]!.id } : null)
        : { kind: "winner" as const, matchId: winnersRounds[round - 1][index * 2].id };
      const b = round === 0
        ? (slots[index * 2 + 1] ? { kind: "team" as const, teamId: slots[index * 2 + 1]!.id } : null)
        : { kind: "winner" as const, matchId: winnersRounds[round - 1][index * 2 + 1].id };
      const match = makeMatch(`w-${round}-${index}`, format === "single" ? "single" : "winners", round, index, a, b);
      current.push(match);
      matches.push(match);
    }
    winnersRounds.push(current);
  }

  if (format === "double" && size > 2) {
    const losersRounds: Match[][] = [];
    const wbRoundCount = winnersRounds.length;
    // Losers rounds alternate between consolidating losses and receiving the
    // next winners-round losses. Each source is explicit to avoid duplicate feeds.
    for (let stage = 0; stage < (wbRoundCount - 1) * 2; stage += 1) {
      const count = size / 2 ** (Math.floor(stage / 2) + 2);
      const current: Match[] = [];
      for (let index = 0; index < count; index += 1) {
        let a: Source | null;
        let b: Source | null;
        if (stage === 0) {
          a = { kind: "loser", matchId: winnersRounds[0][index * 2].id };
          b = { kind: "loser", matchId: winnersRounds[0][index * 2 + 1].id };
        } else if (stage % 2 === 1) {
          a = { kind: "winner", matchId: losersRounds[stage - 1][index].id };
          b = { kind: "loser", matchId: winnersRounds[(stage + 1) / 2][index].id };
        } else {
          a = { kind: "winner", matchId: losersRounds[stage - 1][index * 2].id };
          b = { kind: "winner", matchId: losersRounds[stage - 1][index * 2 + 1].id };
        }
        const match = makeMatch(`l-${stage}-${index}`, "losers", stage, index, a, b);
        current.push(match);
        matches.push(match);
      }
      losersRounds.push(current);
    }
    const final = makeMatch(
      "grand-final", "final", 0, 0,
      { kind: "winner", matchId: winnersRounds.at(-1)![0].id },
      { kind: "winner", matchId: losersRounds.at(-1)![0].id },
    );
    final.label = "Grand Final";
    matches.push(final);
  }

  return { format, teams, matches };
}

export function recalculate(tournament: Tournament, selected: Record<string, string>): Tournament {
  const prior = new Map(tournament.matches.map((match) => [match.id, match]));
  const matches: Match[] = tournament.matches.map((match) => ({ ...match, teamA: null, teamB: null, winnerId: null, bye: false }));
  const resolved = new Map<string, Match>();

  const resolve = (source: Source | null): { known: boolean; team: Team | null } => {
    if (!source) return { known: true, team: null };
    if (source.kind === "team") return { known: true, team: tournament.teams.find((team) => team.id === source.teamId) ?? null };
    const previous = resolved.get(source.matchId);
    if (!previous) return { known: false, team: null };
    if (!previous.winnerId) return previous.bye ? { known: true, team: null } : { known: false, team: null };
    const teamId = source.kind === "winner" ? previous.winnerId : previous.teamA?.id === previous.winnerId ? previous.teamB?.id : previous.teamA?.id;
    return { known: true, team: teamId ? tournament.teams.find((team) => team.id === teamId) ?? null : null };
  };

  for (const match of matches) {
    const a = resolve(match.a);
    const b = resolve(match.b);
    match.teamA = a.team;
    match.teamB = b.team;
    if (!a.known || !b.known) {
      resolved.set(match.id, match);
      continue;
    }
    if (a.team && !b.team || b.team && !a.team) {
      match.winnerId = (a.team ?? b.team)!.id;
      match.bye = true;
    } else if (!a.team && !b.team && a.known && b.known) {
      // No entrant reached this branch (for example, two BYE advances).
      // Resolve it as an empty path so later rounds are not held open.
      match.bye = true;
    } else if (a.team && b.team) {
      const old = prior.get(match.id);
      const candidate = selected[match.id] ?? old?.winnerId ?? null;
      const sameParticipants = old?.teamA?.id === a.team.id && old?.teamB?.id === b.team.id;
      if (sameParticipants && (candidate === a.team.id || candidate === b.team.id)) match.winnerId = candidate;
    }
    resolved.set(match.id, match);
  }
  return { ...tournament, matches };
}

export function setWinner(tournament: Tournament, matchId: string, teamId: string): Tournament {
  const selected: Record<string, string> = {};
  for (const match of tournament.matches) if (match.winnerId) selected[match.id] = match.winnerId;
  selected[matchId] = teamId;
  return recalculate(tournament, selected);
}

export function roundsFor(tournament: Tournament, section: MatchSection): Match[][] {
  const matches = tournament.matches.filter((match) => match.section === section);
  const groups = new Map<number, Match[]>();
  for (const match of matches) groups.set(match.round, [...(groups.get(match.round) ?? []), match]);
  return [...groups.entries()].sort(([a], [b]) => a - b).map(([, group]) => group);
}

export function roundName(section: MatchSection, round: number, total: number): string {
  if (section === "final") return "Grand Final";
  if (section === "losers") return `敗者側 ${round + 1}回戦`;
  const remaining = total - round;
  if (remaining === 1) return "決勝";
  if (remaining === 2) return "準決勝";
  if (remaining === 3) return "準々決勝";
  return `${round + 1}回戦`;
}
