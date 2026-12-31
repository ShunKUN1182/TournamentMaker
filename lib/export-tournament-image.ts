import {
  roundName,
  qualificationForGroup,
  roundsFor,
  standingsForGroup,
  type Match,
  type MatchSection,
  type Team,
  type Tournament,
} from "@/lib/tournament";

const margin = 48;
const rowHeight = 144;
const columnWidth = 280;
const cardWidth = 238;
const cardHeight = 112;
const groupCardHeight = 90;

type BracketLayout = {
  section: MatchSection;
  title: string;
  rounds: Match[][];
  rows: number;
  top: number;
  height: number;
};

function resolveWinner(tournament: Tournament): Team | null {
  const final = tournament.matches.find((match) => match.section === "final") ??
    tournament.matches.find((match) => match.section === "single" && match.round === Math.max(...tournament.matches.map((item) => item.round)));
  if (!final?.winnerId) return null;
  return final.teamA?.id === final.winnerId ? final.teamA : final.teamB?.id === final.winnerId ? final.teamB : null;
}

function getLosses(tournament: Tournament): Record<string, number> {
  const losses: Record<string, number> = {};
  for (const match of tournament.matches) {
    if (match.section === "final" || !match.winnerId || !match.teamA || !match.teamB) continue;
    const loserId = match.teamA.id === match.winnerId ? match.teamB.id : match.teamA.id;
    losses[loserId] = (losses[loserId] ?? 0) + 1;
  }
  return losses;
}

function drawText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number) {
  if (ctx.measureText(text).width <= maxWidth) {
    ctx.fillText(text, x, y);
    return;
  }
  let shortened = text;
  while (shortened.length > 1 && ctx.measureText(shortened + "…").width > maxWidth) shortened = shortened.slice(0, -1);
  ctx.fillText(shortened + "…", x, y);
}

function drawMatch(
  ctx: CanvasRenderingContext2D,
  match: Match,
  x: number,
  y: number,
  losses: Record<string, number>,
  showLosses: boolean,
) {
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(x, y, cardWidth, cardHeight);
  ctx.strokeStyle = "#c9c9c9";
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, cardWidth - 1, cardHeight - 1);
  ctx.fillStyle = "#555555";
  ctx.fillRect(x, y, cardWidth, 3);

  ctx.font = "11px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  ctx.fillStyle = "#777777";
  ctx.textAlign = "left";
  ctx.fillText(match.label, x + 10, y + 20);
  if (match.bye) {
    ctx.textAlign = "right";
    ctx.font = "bold 10px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    ctx.fillStyle = "#555555";
    ctx.fillText("BYE", x + cardWidth - 10, y + 20);
  }

  const drawTeam = (team: Team | null, slotY: number) => {
    ctx.fillStyle = team && match.winnerId === team.id ? "#e9f0e9" : "#f5f5f5";
    ctx.fillRect(x + 8, slotY, cardWidth - 16, 31);
    if (!team) {
      ctx.font = "12px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
      ctx.fillStyle = "#aaaaaa";
      ctx.textAlign = "left";
      ctx.fillText(match.bye ? "BYE" : "未確定", x + 16, slotY + 20);
      return;
    }

    const isWinner = match.winnerId === team.id;
    const lossCount = losses[team.id] ?? 0;
    const status = !match.winnerId ? "" : isWinner ? "勝者" : match.section === "final" ? "敗退" : showLosses && lossCount < 2 ? "敗北" : "敗退";
    ctx.font = (isWinner ? "bold 12px " : "12px ") + "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    ctx.fillStyle = isWinner ? "#172d1a" : match.winnerId ? "#888888" : "#222222";
    ctx.textAlign = "left";
    drawText(ctx, team.name, x + 16, slotY + 20, cardWidth - 75);
    if (status) {
      ctx.font = "bold 10px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
      ctx.fillStyle = "#3d6548";
      ctx.textAlign = "right";
      ctx.fillText(status, x + cardWidth - 16, slotY + 20);
    }
  };

  drawTeam(match.teamA, y + 27);
  drawTeam(match.teamB, y + 60);
  ctx.font = "10px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  ctx.fillStyle = "#777777";
  ctx.textAlign = "left";
  ctx.fillText(match.bye ? "不戦勝" : match.winnerId ? "確定・変更可" : match.teamA && match.teamB ? "未確定" : "対戦相手確定待ち", x + 10, y + 103);
}

export async function createTournamentPng(tournament: Tournament): Promise<Blob> {
  const sections: Array<{ section: MatchSection; title: string }> = tournament.groupStage && tournament.matches.length === 0
    ? []
    : tournament.format === "single"
      ? [{ section: "single", title: tournament.groupStage ? "決勝トーナメント" : "トーナメント" }]
      : [
          ...(tournament.matches.some((match) => match.section === "winners") ? [{ section: "winners" as const, title: "Winners Bracket（勝者側）" }] : []),
          ...(tournament.matches.some((match) => match.section === "losers") ? [{ section: "losers" as const, title: "Losers Bracket（敗者側）" }] : []),
          ...(tournament.matches.some((match) => match.section === "final") ? [{ section: "final" as const, title: "Grand Final（1試合）" }] : []),
        ];

  let nextTop = 190;
  let groupSectionHeight = 0;
  if (tournament.groupStage) {
    const groupRows = Math.ceil(tournament.groupStage.groups.length / 2);
    const maxTeams = Math.max(...tournament.groupStage.groups.map((group) => group.length));
    const maxMatches = Math.max(...tournament.groupStage.groups.map((group, index) => tournament.groupStage!.matches.filter((match) => match.groupIndex === index).length));
    const cardHeightForGroups = groupCardHeight + maxTeams * 22 + maxMatches * 22;
    groupSectionHeight = 62 + groupRows * (cardHeightForGroups + 16);
    nextTop += groupSectionHeight + 42;
  }
  const layouts: BracketLayout[] = sections.map(({ section, title }) => {
    const rounds = roundsFor(tournament, section);
    const rows = rounds[0]?.length ?? 1;
    const layout = { section, title, rounds, rows, top: nextTop, height: 62 + Math.max(rows, 1) * rowHeight };
    nextTop += layout.height + 42;
    return layout;
  });

  const columnCount = Math.max(tournament.groupStage ? 2 : 1, ...layouts.map((layout) => layout.rounds.length));
  const width = margin * 2 + columnCount * columnWidth - (columnWidth - cardWidth);
  const height = nextTop - 42 + margin;
  const scale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable");
  ctx.scale(scale, scale);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);

  ctx.textAlign = "left";
  ctx.font = "bold 11px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  ctx.fillStyle = "#777777";
  ctx.fillText("TOURNAMENT", margin, 28);
  ctx.font = "bold 30px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  ctx.fillStyle = "#171717";
  ctx.fillText("トーナメント表", margin, 67);
  ctx.font = "14px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  ctx.fillStyle = "#666666";
  const groupSummary = tournament.groupStage
    ? `グループリーグ ${tournament.groupStage.groupCount}組・上位${tournament.groupStage.qualifiersPerGroup}チーム通過 → `
    : "";
  ctx.fillText(`${groupSummary}${tournament.format === "single" ? "シングルエリミネーション" : "ダブルエリミネーション"}　/　${tournament.teams.length}チーム`, margin, 94);

  const champion = resolveWinner(tournament);
  ctx.fillStyle = champion ? "#f3f7f2" : "#fafafa";
  ctx.fillRect(margin, 116, width - margin * 2, 58);
  ctx.strokeStyle = champion ? "#b5c3b5" : "#cfcfcf";
  ctx.strokeRect(margin + 0.5, 116.5, width - margin * 2 - 1, 57);
  ctx.fillStyle = champion ? "#46634a" : "#333333";
  ctx.fillRect(margin, 116, 4, 58);
  ctx.font = "13px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  ctx.fillStyle = "#666666";
  ctx.fillText(champion ? "大会優勝" : "優勝", margin + 18, 150);
  ctx.font = "bold 19px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  ctx.fillStyle = champion ? "#25452a" : "#555555";
  ctx.fillText(champion?.name ?? "未確定", margin + 90, 151);
  if (champion) {
    ctx.textAlign = "right";
    ctx.font = "bold 12px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    ctx.fillStyle = "#46634a";
    ctx.fillText("優勝決定", width - margin - 16, 150);
    ctx.textAlign = "left";
  }

  if (tournament.groupStage) {
    const groupTop = 190;
    const groups = tournament.groupStage.groups;
    const maxTeams = Math.max(...groups.map((group) => group.length));
    const maxMatches = Math.max(...groups.map((_, index) => tournament.groupStage!.matches.filter((match) => match.groupIndex === index).length));
    const groupCardHeightValue = groupCardHeight + maxTeams * 22 + maxMatches * 22;
    ctx.font = "bold 18px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    ctx.fillStyle = "#222222";
    ctx.fillText("グループリーグ", margin, groupTop + 22);
    ctx.strokeStyle = "#d6d6d6";
    ctx.beginPath();
    ctx.moveTo(margin, groupTop + 38);
    ctx.lineTo(width - margin, groupTop + 38);
    ctx.stroke();

    groups.forEach((group, groupIndex) => {
      const x = margin + (groupIndex % 2) * columnWidth;
      const y = groupTop + 52 + Math.floor(groupIndex / 2) * (groupCardHeightValue + 16);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(x, y, cardWidth, groupCardHeightValue);
      ctx.strokeStyle = "#d5d5d5";
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, cardWidth - 1, groupCardHeightValue - 1);
      ctx.font = "bold 13px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
      ctx.fillStyle = "#222222";
      ctx.textAlign = "left";
      ctx.fillText(`グループ ${String.fromCharCode(65 + groupIndex)}`, x + 10, y + 19);

      const standings = standingsForGroup(tournament, groupIndex);
      const assessment = qualificationForGroup(tournament, groupIndex);
      ctx.font = "bold 10px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
      ctx.fillStyle = "#777777";
      ctx.fillText("順位", x + 10, y + 38);
      ctx.fillText("チーム", x + 50, y + 38);
      ctx.fillText("勝", x + 174, y + 38);
      ctx.fillText("通過", x + 207, y + 38);
      standings.forEach((standing, index) => {
        const rowY = y + 57 + index * 22;
        const tied = standings.filter((item) => item.rank === standing.rank).length > 1;
        const needsChoice = assessment.decision?.tiedTeams.some((team) => team.id === standing.team.id) ?? false;
        const selected = tournament.groupStage!.manualQualifiers[String(groupIndex)]?.includes(standing.team.id) ?? false;
        const passed = assessment.qualified.some((team) => team.id === standing.team.id);
        ctx.font = "11px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
        ctx.fillStyle = "#444444";
        ctx.fillText(`${standing.rank}位${tied ? "同" : ""}`, x + 10, rowY);
        drawText(ctx, standing.team.name, x + 58, rowY, 104);
        ctx.textAlign = "center";
        ctx.fillText(String(standing.wins), x + 180, rowY);
        ctx.textAlign = "right";
        ctx.fillStyle = passed ? "#46634a" : needsChoice ? selected ? "#46634a" : "#8a5b18" : "#999999";
        ctx.fillText(passed || selected ? "通過" : needsChoice ? "選択" : "—", x + cardWidth - 10, rowY);
        ctx.textAlign = "left";
      });

      const fixtureTop = y + 66 + maxTeams * 22;
      ctx.font = "bold 10px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
      ctx.fillStyle = "#777777";
      ctx.fillText("対戦結果", x + 10, fixtureTop);
      const groupMatches = tournament.groupStage!.matches.filter((match) => match.groupIndex === groupIndex);
      groupMatches.forEach((match, matchIndex) => {
        const teamA = tournament.teams.find((team) => team.id === match.teamAId);
        const teamB = tournament.teams.find((team) => team.id === match.teamBId);
        if (!teamA || !teamB) return;
        const rowY = fixtureTop + 20 + matchIndex * 22;
        ctx.font = "10px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
        ctx.fillStyle = "#555555";
        drawText(ctx, `${teamA.name} vs ${teamB.name}`, x + 10, rowY, 165);
        ctx.textAlign = "right";
        ctx.fillStyle = "#46634a";
        ctx.fillText(match.winnerId ? (match.winnerId === teamA.id ? "左 勝ち" : "右 勝ち") : "未確定", x + cardWidth - 10, rowY);
        ctx.textAlign = "left";
      });
    });
  }

  const losses = getLosses(tournament);
  for (const layout of layouts) {
    ctx.font = "bold 18px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
    ctx.fillStyle = "#222222";
    ctx.fillText(layout.title, margin, layout.top + 22);
    ctx.strokeStyle = "#d6d6d6";
    ctx.beginPath();
    ctx.moveTo(margin, layout.top + 38);
    ctx.lineTo(width - margin, layout.top + 38);
    ctx.stroke();

    const gridTop = layout.top + 62;
    const positions: Array<Array<{ x: number; y: number }>> = [];
    for (let roundIndex = 0; roundIndex < layout.rounds.length; roundIndex += 1) {
      const matches = layout.rounds[roundIndex];
      const x = margin + roundIndex * columnWidth;
      ctx.font = "bold 12px system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
      ctx.fillStyle = "#333333";
      ctx.fillText(roundName(layout.section, roundIndex, layout.rounds.length), x + 8, layout.top + 56);
      ctx.strokeStyle = "#474747";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, layout.top + 63);
      ctx.lineTo(x + cardWidth, layout.top + 63);
      ctx.stroke();

      const span = layout.section === "losers" ? layout.rows / matches.length : 2 ** roundIndex;
      positions.push(matches.map((match, matchIndex) => ({
        x,
        y: gridTop + (matchIndex * span + span / 2) * rowHeight - cardHeight / 2,
      })));
    }

    ctx.strokeStyle = "#b4b4b4";
    ctx.lineWidth = 1.25;
    if (layout.section === "losers") {
      for (let roundIndex = 0; roundIndex < positions.length - 1; roundIndex += 1) {
        const fromMatches = layout.rounds[roundIndex];
        const toMatches = layout.rounds[roundIndex + 1];
        for (let targetIndex = 0; targetIndex < toMatches.length; targetIndex += 1) {
          const targetMatch = toMatches[targetIndex];
          const target = positions[roundIndex + 1][targetIndex];
          const sourceIds = [targetMatch.a, targetMatch.b]
            .flatMap((source) => source?.kind === "winner" ? [source.matchId] : []);
          for (const sourceId of new Set(sourceIds)) {
            const sourceIndex = fromMatches.findIndex((match) => match.id === sourceId);
            const source = positions[roundIndex][sourceIndex];
            if (!source || !target) continue;
            const fromX = source.x + cardWidth;
            const toX = target.x;
            const middleX = (fromX + toX) / 2;
            const fromY = source.y + cardHeight / 2;
            const toY = target.y + cardHeight / 2;
            ctx.beginPath();
            ctx.moveTo(fromX, fromY);
            ctx.lineTo(middleX, fromY);
            ctx.lineTo(middleX, toY);
            ctx.lineTo(toX, toY);
            ctx.stroke();
          }
        }
      }
    } else {
      for (let roundIndex = 0; roundIndex < positions.length - 1; roundIndex += 1) {
        for (let nextIndex = 0; nextIndex < positions[roundIndex + 1].length; nextIndex += 1) {
          const upper = positions[roundIndex][nextIndex * 2];
          const lower = positions[roundIndex][nextIndex * 2 + 1];
          const next = positions[roundIndex + 1][nextIndex];
          if (!upper || !lower || !next) continue;
          const fromX = upper.x + cardWidth;
          const toX = next.x;
          const middleX = (fromX + toX) / 2;
          const upperY = upper.y + cardHeight / 2;
          const lowerY = lower.y + cardHeight / 2;
          const nextY = next.y + cardHeight / 2;
          ctx.beginPath();
          ctx.moveTo(fromX, upperY);
          ctx.lineTo(middleX, upperY);
          ctx.moveTo(fromX, lowerY);
          ctx.lineTo(middleX, lowerY);
          ctx.moveTo(middleX, upperY);
          ctx.lineTo(middleX, lowerY);
          ctx.lineTo(middleX, nextY);
          ctx.lineTo(toX, nextY);
          ctx.stroke();
        }
      }
    }

    layout.rounds.forEach((matches, roundIndex) => {
      matches.forEach((match, matchIndex) => {
        const position = positions[roundIndex][matchIndex];
        drawMatch(ctx, match, position.x, position.y, losses, tournament.format === "double");
      });
    });
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => result ? resolve(result) : reject(new Error("PNG export failed")), "image/png");
  });
  return blob;
}

export function downloadTournamentPng(blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `tournament-${new Date().toISOString().slice(0, 10)}.png`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
