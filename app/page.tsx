"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Fragment } from "react";
import styles from "./page.module.css";
import { createTournamentPng, downloadTournamentPng } from "@/lib/export-tournament-image";
import {
  createTournament,
  createGroupTournament,
  openingPosition,
  qualificationForGroup,
  recalculate,
  roundName,
  roundsFor,
  setGroupMatchWinner,
  setGroupQualifiers,
  setWinner,
  standingsForGroup,
  type GroupMatch,
  type GroupStage,
  type Match,
  type MatchSection,
  type Tournament,
  type TournamentFormat,
} from "@/lib/tournament";

type Step = "setup" | "teams" | "bracket";
type TournamentMode = TournamentFormat | "groups";
const MAX_TEAMS = 32;
const TOURNAMENT_STORAGE_KEY = "tournament-maker-current-tournament";
const formatNames: Record<TournamentFormat, string> = {
  single: "シングルエリミネーション",
  double: "ダブルエリミネーション",
};

export default function Home() {
  const [step, setStep] = useState<Step>("setup");
  const [count, setCount] = useState(8);
  const [format, setFormat] = useState<TournamentMode>("single");
  const [playoffFormat, setPlayoffFormat] = useState<TournamentFormat>("single");
  const [groupCount, setGroupCount] = useState(2);
  const [qualifiersPerGroup, setQualifiersPerGroup] = useState<1 | 2>(1);
  const [names, setNames] = useState<string[]>(Array.from({ length: 8 }, (_, i) => "チーム" + (i + 1)));
  const [errors, setErrors] = useState<number[]>([]);
  const [tournament, setTournament] = useState<Tournament | null>(null);
  const [storageReady, setStorageReady] = useState(false);
  const [finishConfirmationOpen, setFinishConfirmationOpen] = useState(false);
  const [pendingResultChange, setPendingResultChange] = useState<{ kind: "bracket" | "group"; matchId: string; teamId: string } | null>(null);
  const [exportingImage, setExportingImage] = useState(false);
  const [exportError, setExportError] = useState("");
  const [imagePreview, setImagePreview] = useState<{ blob: Blob; url: string } | null>(null);
  const finishConfirmationRef = useRef<HTMLDivElement>(null);
  const resultChangeConfirmationRef = useRef<HTMLDivElement>(null);
  const imagePreviewRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(TOURNAMENT_STORAGE_KEY);
      if (saved) {
        const parsed: unknown = JSON.parse(saved);
        if (isTournament(parsed)) {
          setTournament(parsed);
          setCount(parsed.teams.length);
          setNames(parsed.teams.map((team) => team.name));
          setFormat(parsed.format);
          if (parsed.groupStage) setFormat("groups");
          setPlayoffFormat(parsed.format);
          if (parsed.groupStage) {
            setGroupCount(parsed.groupStage.groupCount);
            setQualifiersPerGroup(parsed.groupStage.qualifiersPerGroup);
          }
          setStep("bracket");
        } else {
          window.localStorage.removeItem(TOURNAMENT_STORAGE_KEY);
        }
      }
    } catch {
      try {
        window.localStorage.removeItem(TOURNAMENT_STORAGE_KEY);
      } catch {
        // Storage can be disabled by the browser; start with a fresh setup.
      }
    } finally {
      setStorageReady(true);
    }
  }, []);

  useEffect(() => {
    if (!storageReady) return;
    try {
      if (tournament) window.localStorage.setItem(TOURNAMENT_STORAGE_KEY, JSON.stringify(tournament));
      else window.localStorage.removeItem(TOURNAMENT_STORAGE_KEY);
    } catch {
      // The tournament remains usable for this session if storage is unavailable.
    }
  }, [storageReady, tournament]);

  useEffect(() => {
    if (finishConfirmationOpen) finishConfirmationRef.current?.focus();
  }, [finishConfirmationOpen]);

  useEffect(() => {
    if (pendingResultChange) resultChangeConfirmationRef.current?.focus();
  }, [pendingResultChange]);

  useEffect(() => {
    if (imagePreview) imagePreviewRef.current?.focus();
    return () => {
      if (imagePreview) URL.revokeObjectURL(imagePreview.url);
    };
  }, [imagePreview]);

  const updateCount = (value: number) => {
    setCount(value);
    setGroupCount(Math.min(Math.max(2, Math.ceil(value / 4)), Math.floor(value / 2)));
    setNames((current) => Array.from({ length: value }, (_, i) => current[i] ?? "チーム" + (i + 1)));
  };
  const create = () => {
    const invalid = names.slice(0, count).flatMap((name, index) => name.trim() ? [] : [index]);
    setErrors(invalid);
    if (invalid.length) return;
    const nextTournament = format === "groups"
      ? createGroupTournament(names.slice(0, count), groupCount, qualifiersPerGroup, playoffFormat)
      : createTournament(names.slice(0, count), format);
    setTournament(recalculate(nextTournament, {}));
    setStep("bracket");
  };
  const finishTournament = () => {
    try {
      window.localStorage.removeItem(TOURNAMENT_STORAGE_KEY);
    } catch {
      // Continue ending the tournament in the current session if storage is unavailable.
    }
    setTournament(null);
    setStep("setup");
    setErrors([]);
    setFinishConfirmationOpen(false);
  };

  if (step === "bracket" && tournament) {
    const exportImage = async () => {
      setExportingImage(true);
      setExportError("");
      try {
        const blob = await createTournamentPng(tournament);
        setImagePreview({ blob, url: URL.createObjectURL(blob) });
      } catch {
        setExportError("画像を保存できませんでした。もう一度お試しください。");
      } finally {
        setExportingImage(false);
      }
    };
    const setMatchWinner = (id: string, teamId: string) => {
      const match = tournament.matches.find((item) => item.id === id);
      if (!match || match.winnerId === teamId) return;
      if (match.winnerId) {
        setPendingResultChange({ kind: "bracket", matchId: id, teamId });
        return;
      }
      setTournament(setWinner(tournament, id, teamId));
    };
    const setGroupWinner = (id: string, teamId: string) => {
      const match = tournament.groupStage?.matches.find((item) => item.id === id);
      if (!match || match.winnerId === teamId) return;
      if (match.winnerId) {
        setPendingResultChange({ kind: "group", matchId: id, teamId });
        return;
      }
      setTournament(setGroupMatchWinner(tournament, id, teamId));
    };
    const confirmResultChange = () => {
      if (!pendingResultChange) return;
      setTournament(pendingResultChange.kind === "group"
        ? setGroupMatchWinner(tournament, pendingResultChange.matchId, pendingResultChange.teamId)
        : setWinner(tournament, pendingResultChange.matchId, pendingResultChange.teamId));
      setPendingResultChange(null);
    };
    return (
      <main className={styles.shell}>
        <Header />
        <section className={styles.bracketHeading}>
          <div><p className={styles.eyebrow}>TOURNAMENT</p><h1>トーナメント表</h1><p className={styles.summary}>{`${tournament.groupStage ? `グループリーグ ${tournament.groupStage.groupCount}組・上位${tournament.groupStage.qualifiersPerGroup}チーム通過 → ${formatNames[tournament.format]}` : formatNames[tournament.format]}　/　${tournament.teams.length}チーム`}</p></div>
          <div className={styles.bracketActions}>
            <button className={styles.secondaryButton} onClick={exportImage} disabled={exportingImage}>{exportingImage ? "画像を作成中…" : "画像を保存"}</button>
            <button className={styles.secondaryButton} onClick={() => setFinishConfirmationOpen(true)}>大会を終了する</button>
          </div>
        </section>
        {exportError && <p className={styles.exportError} role="alert">{exportError}</p>}
        {(!tournament.groupStage || tournament.matches.length > 0) && <Champion tournament={tournament} />}
        {tournament.groupStage && <GroupStagePanel tournament={tournament} onWinner={setGroupWinner} onQualifiers={(index, ids) => setTournament(setGroupQualifiers(tournament, index, ids))} />}
        {tournament.matches.length > 0 && (tournament.format === "single" ? (
          <BracketSection title={tournament.groupStage ? "決勝トーナメント" : "トーナメント"} section="single" tournament={tournament} onWinner={setMatchWinner} />
        ) : (
          <>
            {tournament.matches.some((match) => match.section === "winners") && <BracketSection title="Winners Bracket（勝者側）" section="winners" tournament={tournament} onWinner={setMatchWinner} />}
            {tournament.matches.some((match) => match.section === "losers") && <BracketSection title="Losers Bracket（敗者側）" section="losers" tournament={tournament} onWinner={setMatchWinner} />}
            {tournament.matches.some((match) => match.section === "final") && <BracketSection title="Grand Final（1試合）" section="final" tournament={tournament} onWinner={setMatchWinner} />}
          </>
        ))}
        <p className={styles.help}>チーム名を選ぶと勝者を確定できます。確定後も、同じ試合で勝者を選び直せます。</p>
        {finishConfirmationOpen && (
          <div
            ref={finishConfirmationRef}
            className={styles.confirmOverlay}
            role="dialog"
            aria-modal="true"
            aria-labelledby="finish-confirmation-title"
            tabIndex={-1}
            onClick={(event) => {
              if (event.target === event.currentTarget) setFinishConfirmationOpen(false);
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") setFinishConfirmationOpen(false);
            }}
          >
            <section className={styles.confirmDialog}>
              <h2 id="finish-confirmation-title">大会を終了してよろしいですか？</h2>
              <div className={styles.confirmActions}>
                <button className={styles.secondaryButton} onClick={() => setFinishConfirmationOpen(false)}>終了しない</button>
                <button className={styles.primaryButton} onClick={finishTournament}>終了する</button>
              </div>
            </section>
          </div>
        )}
        {pendingResultChange && (
          <div
            ref={resultChangeConfirmationRef}
            className={styles.confirmOverlay}
            role="dialog"
            aria-modal="true"
            aria-labelledby="result-change-confirmation-title"
            tabIndex={-1}
            onClick={(event) => {
              if (event.target === event.currentTarget) setPendingResultChange(null);
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") setPendingResultChange(null);
            }}
          >
            <section className={styles.confirmDialog}>
              <h2 id="result-change-confirmation-title">試合結果を変更してよろしいですか？</h2>
              <p>{pendingResultChange.kind === "group" ? "グループ順位や決勝トーナメントの通過者が変わる場合があります。" : "後続の対戦相手や登録済みの勝敗が変わる場合があります。"}</p>
              <div className={styles.confirmActions}>
                <button className={styles.secondaryButton} onClick={() => setPendingResultChange(null)}>変更しない</button>
                <button className={styles.primaryButton} onClick={confirmResultChange}>変更する</button>
              </div>
            </section>
          </div>
        )}
        {imagePreview && (
          <div
            ref={imagePreviewRef}
            className={styles.confirmOverlay}
            role="dialog"
            aria-modal="true"
            aria-labelledby="image-preview-title"
            tabIndex={-1}
            onClick={(event) => {
              if (event.target === event.currentTarget) setImagePreview(null);
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") setImagePreview(null);
            }}
          >
            <section className={styles.imagePreviewDialog}>
              <h2 id="image-preview-title">この画像を保存しますか？</h2>
              <div className={styles.imagePreviewFrame}>
                <img className={styles.imagePreview} src={imagePreview.url} alt="現在の大会進捗をまとめた PNG のプレビュー" />
              </div>
              <div className={styles.confirmActions}>
                <button className={styles.secondaryButton} onClick={() => setImagePreview(null)}>キャンセル</button>
                <button
                  className={styles.primaryButton}
                  onClick={() => {
                    downloadTournamentPng(imagePreview.blob);
                    setImagePreview(null);
                  }}
                >保存する</button>
              </div>
            </section>
          </div>
        )}
      </main>
    );
  }

  return (
    <main className={styles.shell}>
      <Header />
      {step === "setup" ? (
        <section className={styles.formSection}>
          <p className={styles.eyebrow}>SETUP / 01</p><h1>大会を設定</h1>
          <label className={styles.fieldLabel} htmlFor="team-count">参加チーム数</label>
          <select id="team-count" className={styles.select} value={count} onChange={(event) => updateCount(Number(event.target.value))}>
            {Array.from({ length: MAX_TEAMS - 3 }, (_, i) => i + 4).map((n) => <option key={n} value={n}>{n}チーム</option>)}
          </select>
          <fieldset className={styles.formatFieldset}>
            <legend className={styles.fieldLabel}>トーナメント形式</legend>
            {(["single", "double", "groups"] as const).map((value) => (
              <label className={styles.radioRow} key={value}>
                <input type="radio" name="format" value={value} checked={format === value} onChange={() => setFormat(value)} />
                <span><strong>{value === "groups" ? "グループリーグからトーナメント" : formatNames[value]}</strong><small>{value === "single" ? "1敗で敗退します。" : value === "double" ? "2敗で敗退します。決勝は1試合です。" : "総当たりの順位から決勝トーナメントへ進みます。"}</small></span>
              </label>
            ))}
          </fieldset>
          {format === "groups" && (
            <div className={styles.groupSetup}>
              <label className={styles.fieldLabel} htmlFor="group-count">グループ数</label>
              <select id="group-count" className={styles.select} value={groupCount} onChange={(event) => setGroupCount(Number(event.target.value))}>
                {Array.from({ length: Math.max(1, Math.floor(count / 2) - 1) }, (_, index) => index + 2).map((value) => <option key={value} value={value}>{value}グループ</option>)}
              </select>
              <p className={styles.groupSetupHelp}>チームは各グループに均等に分かれ、余りは先のグループから1チームずつ加わります。</p>
              <label className={styles.fieldLabel} htmlFor="qualifiers-per-group">各グループからの通過人数</label>
              <select id="qualifiers-per-group" className={styles.select} value={qualifiersPerGroup} onChange={(event) => setQualifiersPerGroup(Number(event.target.value) as 1 | 2)}>
                <option value={1}>1位のみ</option><option value={2}>1位・2位</option>
              </select>
              <fieldset className={styles.formatFieldset}>
                <legend className={styles.fieldLabel}>決勝トーナメント形式</legend>
                {(["single", "double"] as const).map((value) => (
                  <label className={styles.radioRow} key={value}>
                    <input type="radio" name="playoff-format" value={value} checked={playoffFormat === value} onChange={() => setPlayoffFormat(value)} />
                    <span><strong>{formatNames[value]}</strong><small>{value === "single" ? "1敗で敗退します。" : "2敗で敗退します。決勝は1試合です。"}</small></span>
                  </label>
                ))}
              </fieldset>
            </div>
          )}
          <button className={styles.primaryButton} onClick={() => setStep("teams")}>チーム名を入力する</button>
        </section>
      ) : (
        <section className={styles.formSection}>
          <p className={styles.eyebrow}>TEAMS / 02</p><h1>チーム名を入力</h1>
          <p className={styles.intro}>入力番号はシード順です。初戦の位置を確認できます。BYEがある場合は標準シード配置で上位シードから不戦勝になります。</p>
          <div className={styles.teamList}>
            {names.slice(0, count).map((name, index) => (
              <label className={styles.teamRow + (errors.includes(index) ? " " + styles.invalid : "")} key={index}>
                <span className={styles.teamNumber}>{String(index + 1).padStart(2, "0")}</span>
                <input value={name} aria-label={"チーム" + (index + 1) + "の名前"} aria-invalid={errors.includes(index)}
                  onChange={(event) => setNames((current) => current.map((item, i) => i === index ? event.target.value : item))}
                  placeholder={"チーム" + (index + 1)} />
                <span className={styles.position}>{openingPosition(count, index + 1)}</span>
                {errors.includes(index) && <small className={styles.error}>チーム名を入力してください</small>}
              </label>
            ))}
          </div>
          <div className={styles.actions}>
            <button className={styles.secondaryButton} onClick={() => setStep("setup")}>設定に戻る</button>
            <button className={styles.primaryButton} onClick={create}>トーナメント表を生成</button>
          </div>
        </section>
      )}
    </main>
  );
}

function isTournament(value: unknown): value is Tournament {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<Tournament>;
  return (candidate.format === "single" || candidate.format === "double") &&
    Array.isArray(candidate.teams) && candidate.teams.length >= 4 && candidate.teams.length <= MAX_TEAMS &&
    candidate.teams.every((team) => team && typeof team.id === "string" && typeof team.name === "string" && typeof team.seed === "number") &&
    Array.isArray(candidate.matches) && candidate.matches.every((match) => match && typeof match.id === "string" &&
      ["single", "winners", "losers", "final"].includes(match.section) && typeof match.round === "number" && typeof match.index === "number" &&
      typeof match.label === "string" && (match.winnerId === null || typeof match.winnerId === "string") &&
      (match.teamA === null || isTeam(match.teamA)) && (match.teamB === null || isTeam(match.teamB)) &&
      typeof match.bye === "boolean" && (match.a === null || isSource(match.a)) && (match.b === null || isSource(match.b))) &&
    (candidate.groupStage === undefined || isGroupStage(candidate.groupStage));
}

function isGroupStage(value: unknown): value is GroupStage {
  if (!value || typeof value !== "object") return false;
  const stage = value as Partial<GroupStage>;
  if (typeof stage.groupCount !== "number" || stage.groupCount < 2 || stage.groupCount > MAX_TEAMS / 2 ||
    (stage.qualifiersPerGroup !== 1 && stage.qualifiersPerGroup !== 2) ||
    !Array.isArray(stage.groups) || stage.groups.length !== stage.groupCount ||
    !stage.groups.every((group) => Array.isArray(group) && group.length >= 2 && group.every((id) => typeof id === "string")) ||
    !Array.isArray(stage.matches) || !stage.matches.every((match) => match && typeof match.id === "string" && Number.isInteger(match.groupIndex) &&
      match.groupIndex >= 0 && match.groupIndex < stage.groupCount! && typeof match.teamAId === "string" && typeof match.teamBId === "string" &&
      match.teamAId !== match.teamBId && stage.groups![match.groupIndex]?.includes(match.teamAId) && stage.groups![match.groupIndex]?.includes(match.teamBId) &&
      (match.winnerId === null || match.winnerId === match.teamAId || match.winnerId === match.teamBId)) ||
    !stage.manualQualifiers || typeof stage.manualQualifiers !== "object" || Array.isArray(stage.manualQualifiers)) return false;
  return Object.values(stage.manualQualifiers).every((ids) => Array.isArray(ids) && ids.every((id) => typeof id === "string"));
}

function isTeam(value: unknown): value is Tournament["teams"][number] {
  if (!value || typeof value !== "object") return false;
  const team = value as Partial<Tournament["teams"][number]>;
  return typeof team.id === "string" && typeof team.name === "string" && typeof team.seed === "number";
}

function isSource(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const source = value as { kind?: unknown; teamId?: unknown; matchId?: unknown };
  return source.kind === "team" ? typeof source.teamId === "string" :
    (source.kind === "winner" || source.kind === "loser") && typeof source.matchId === "string";
}

function Header() {
  return <header className={styles.header}><a href="/" className={styles.brand}>Tournament Maker</a><span>大会運営ツール</span></header>;
}

function Champion({ tournament }: { tournament: Tournament }) {
  const final = tournament.matches.find((match) => match.section === "final") ??
    tournament.matches.find((match) => match.section === "single" && match.round === Math.max(...tournament.matches.map((item) => item.round)));
  const winner = final && final.teamA?.id === final.winnerId ? final.teamA : final && final.teamB?.id === final.winnerId ? final.teamB : null;
  const [celebrationOpen, setCelebrationOpen] = useState(false);
  const celebrationRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setCelebrationOpen(Boolean(winner));
  }, [winner?.id]);
  useEffect(() => {
    if (celebrationOpen) celebrationRef.current?.focus();
  }, [celebrationOpen]);
  const closeCelebration = () => setCelebrationOpen(false);
  return (
    <>
      <section className={styles.champion + (winner ? " " + styles.championWon : "")} aria-live="polite">
        <span>{winner ? "大会優勝" : "優勝"}</span>
        <strong>{winner?.name ?? "未確定"}</strong>
        {winner && <b className={styles.wonLabel}>優勝決定</b>}
      </section>
      {winner && celebrationOpen && (
        <div
          ref={celebrationRef}
          className={styles.celebrationOverlay}
          role="dialog"
          aria-modal="true"
          aria-labelledby="celebration-title"
          tabIndex={-1}
          onClick={closeCelebration}
          onKeyDown={(event) => {
            if (event.key === "Escape" || event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              closeCelebration();
            }
          }}
        >
          <div className={styles.celebrationConfetti} aria-hidden="true">
            {Array.from({ length: 28 }, (_, index) => (
              <i
                key={index}
                style={{
                  left: ((index * 37 + 7) % 100) + "%",
                  animationDelay: "-" + ((index % 11) * 0.24) + "s",
                  animationDuration: 3.4 + (index % 4) * 0.45 + "s",
                }}
              />
            ))}
          </div>
          <div className={styles.celebrationContent}>
            <span className={styles.celebrationStar} aria-hidden="true">✦</span>
            <p className={styles.celebrationKicker}>TOURNAMENT CHAMPION</p>
            <h2 id="celebration-title">優勝</h2>
            <p className={styles.celebrationWinner}>{winner.name}</p>
            <p className={styles.celebrationMessage}>おめでとうございます</p>
          </div>
        </div>
      )}
    </>
  );
}

function GroupStagePanel({ tournament, onWinner, onQualifiers }: {
  tournament: Tournament;
  onWinner: (matchId: string, teamId: string) => void;
  onQualifiers: (groupIndex: number, teamIds: string[]) => void;
}) {
  const [editingTieBreaks, setEditingTieBreaks] = useState<Record<number, boolean>>({});
  const stage = tournament.groupStage;
  if (!stage) return null;
  const allComplete = stage.matches.every((match) => match.winnerId);
  return (
    <section className={styles.groupStageSection}>
      <h2>グループリーグ</h2>
      <p className={styles.groupIntro}>各グループ内で1回ずつ総当たりを行います。勝利数で順位を決め、2チーム同率の場合は直接対戦の勝者を上位にします。</p>
      <div className={styles.groupGrid}>
        {stage.groups.map((teamIds, groupIndex) => {
          const standings = standingsForGroup(tournament, groupIndex);
          const groupMatches = stage.matches.filter((match) => match.groupIndex === groupIndex);
          const groupComplete = groupMatches.every((match) => match.winnerId);
          const qualification = groupComplete ? qualificationForGroup(tournament, groupIndex) : { qualified: [], decision: null };
          const baseQualification = groupComplete
            ? qualificationForGroup({
                ...tournament,
                groupStage: { ...stage, manualQualifiers: { ...stage.manualQualifiers, [String(groupIndex)]: [] } },
              }, groupIndex)
            : { qualified: [], decision: null };
          const editing = Boolean(editingTieBreaks[groupIndex]);
          const decision = qualification.decision ?? (editing ? baseQualification.decision : null);
          const selected = (stage.manualQualifiers[String(groupIndex)] ?? []).filter((id) =>
            decision?.tiedTeams.some((team) => team.id === id),
          );
          const passedIds = new Set(qualification.qualified.map((team) => team.id));
          const tiedIds = new Set(decision?.tiedTeams.map((team) => team.id) ?? []);
          const setSelected = (teamId: string, checked: boolean) => {
            if (!decision) return;
            const next = checked
              ? [...selected, teamId].slice(0, decision.slots)
              : selected.filter((id) => id !== teamId);
            onQualifiers(groupIndex, next);
          };
          return (
            <article className={styles.groupCard} key={groupIndex}>
              <h3>グループ {String.fromCharCode(65 + groupIndex)}</h3>
              <div className={styles.groupTableScroll}>
                <table className={styles.groupTable}>
                  <thead><tr><th>順位</th><th>チーム</th><th>勝</th><th>通過</th></tr></thead>
                  <tbody>{standings.map((standing) => {
                    const isTied = standings.filter((item) => item.rank === standing.rank).length > 1;
                    const manualChoice = decision && tiedIds.has(standing.team.id);
                    return (
                      <tr key={standing.team.id}>
                        <td>{standing.rank}位{isTied && <small className={styles.tieLabel}>同率</small>}</td>
                        <td>{standing.team.name}</td>
                        <td>{standing.wins}</td>
                        <td>
                          {manualChoice ? (
                            <label className={styles.qualifierChoice}>
                              <input type="checkbox" checked={selected.includes(standing.team.id)} onChange={(event) => setSelected(standing.team.id, event.target.checked)} />
                              選択
                            </label>
                          ) : groupComplete && passedIds.has(standing.team.id) ? "通過" : "—"}
                        </td>
                      </tr>
                    );
                  })}</tbody>
                </table>
              </div>
              {groupComplete && decision && (
                <p className={styles.tieBreakPrompt}>
                  同率の通過枠があるため、{decision.slots}チームを選択してください（{selected.length}/{decision.slots}）。
                  {editing && selected.length === decision.slots && <button className={styles.tieConfirmButton} onClick={() => setEditingTieBreaks((current) => ({ ...current, [groupIndex]: false }))}>この選択で確定</button>}
                </p>
              )}
              {groupComplete && !decision && baseQualification.decision && !editing && !tournament.matches.some((match) => match.winnerId && !match.bye) && (
                <button className={styles.tieEditButton} onClick={() => setEditingTieBreaks((current) => ({ ...current, [groupIndex]: true }))}>同率通過者を変更</button>
              )}
              <div className={styles.groupMatchList}>
                {groupMatches.map((match, matchIndex) => (
                  <GroupMatchCard key={match.id} match={match} index={matchIndex} tournament={tournament} onWinner={onWinner} />
                ))}
              </div>
            </article>
          );
        })}
      </div>
      {!allComplete && <p className={styles.playoffPending}>グループリーグの全試合が確定すると、順位に応じて決勝トーナメントが作成されます。</p>}
    </section>
  );
}

function GroupMatchCard({ match, index, tournament, onWinner }: {
  match: GroupMatch; index: number; tournament: Tournament; onWinner: (matchId: string, teamId: string) => void;
}) {
  const teamA = tournament.teams.find((team) => team.id === match.teamAId);
  const teamB = tournament.teams.find((team) => team.id === match.teamBId);
  if (!teamA || !teamB) return null;
  return (
    <article className={styles.groupMatch}>
      <span className={styles.groupMatchLabel}>試合 {index + 1}</span>
      {[teamA, teamB].map((team) => {
        const winner = match.winnerId === team.id;
        const loser = Boolean(match.winnerId && !winner);
        return (
          <button
            key={team.id}
            className={styles.groupTeamSlot + (winner ? " " + styles.groupWinner : "") + (loser ? " " + styles.groupLoser : "")}
            onClick={() => onWinner(match.id, team.id)}
          >
            <span>{team.name}</span><b>{winner ? "勝者" : loser ? "敗北" : ""}</b>
          </button>
        );
      })}
      <span className={styles.groupMatchState}>{match.winnerId ? "確定・変更可" : "未確定"}</span>
    </article>
  );
}

function BracketSection({ title, section, tournament, onWinner }: {
  title: string; section: MatchSection; tournament: Tournament; onWinner: (matchId: string, teamId: string) => void;
}) {
  const rounds = useMemo(() => roundsFor(tournament, section), [tournament, section]);
  const losses = useMemo(() => {
    const totals: Record<string, number> = {};
    for (const match of tournament.matches) {
      if (match.section === "final" || !match.winnerId || !match.teamA || !match.teamB) continue;
      const loserId = match.teamA.id === match.winnerId ? match.teamB.id : match.teamA.id;
      totals[loserId] = (totals[loserId] ?? 0) + 1;
    }
    return totals;
  }, [tournament]);
  if (!rounds.length) return null;
  return (
    <section className={styles.bracketSection}>
      <h2>{title}</h2>
      <div className={styles.bracketScroll}><div className={styles.rounds}>
        {rounds.map((matches, index) => (
          <Fragment key={section + "-" + index}>
            <div className={styles.round}>
              <h3>{roundName(section, index, rounds.length)}</h3>
              <div className={styles.matchList}>{matches.map((match, matchIndex) => {
                const span = section === "losers" ? rounds[0].length / matches.length : 2 ** index;
                return <div className={styles.matchPosition} key={match.id} style={{ gridRow: (matchIndex * span + 1) + " / span " + span }}>
                  <MatchCard match={match} losses={losses} showLosses={tournament.format === "double"} onWinner={onWinner} />
                </div>;
              })}</div>
            </div>
            {index < rounds.length - 1 && (section === "losers"
              ? <LosersConnector fromMatches={matches} toMatches={rounds[index + 1]} baseCount={rounds[0].length} />
              : <Connector matchCount={rounds[0].length} round={index} />)}
          </Fragment>
        ))}
      </div></div>
    </section>
  );
}

function Connector({ matchCount, round }: { matchCount: number; round: number }) {
  const rowHeight = 140;
  const span = 2 ** round;
  const nextCount = Math.ceil(matchCount / (span * 2));
  return (
    <svg className={styles.connector} width="32" height={matchCount * rowHeight} aria-hidden="true">
      {Array.from({ length: nextCount }, (_, index) => {
        const top = ((index * 2) * span + span / 2) * rowHeight;
        const bottom = ((index * 2 + 1) * span + span / 2) * rowHeight;
        const middle = (index * span * 2 + span) * rowHeight;
        return <path key={index} d={"M0 " + top + " H16 M0 " + bottom + " H16 M16 " + top + " V" + bottom + " M16 " + middle + " H32"} />;
      })}
    </svg>
  );
}

function LosersConnector({ fromMatches, toMatches, baseCount }: { fromMatches: Match[]; toMatches: Match[]; baseCount: number }) {
  const rowHeight = 140;
  const height = baseCount * rowHeight;
  return (
    <svg className={styles.connector} width="32" height={height} aria-hidden="true">
      {toMatches.flatMap((match) => {
        const targetIndex = toMatches.indexOf(match);
        const targetY = (targetIndex + 0.5) * (baseCount / toMatches.length) * rowHeight;
        const sourceIds = [match.a, match.b]
          .flatMap((source) => source?.kind === "winner" ? [source.matchId] : []);
        return [...new Set(sourceIds)].flatMap((sourceId) => {
          const sourceIndex = fromMatches.findIndex((sourceMatch) => sourceMatch.id === sourceId);
          if (sourceIndex < 0) return [];
          const sourceY = (sourceIndex + 0.5) * (baseCount / fromMatches.length) * rowHeight;
          return [<path key={match.id + "-" + sourceId} d={"M0 " + sourceY + " H16 V" + targetY + " H32"} />];
        });
      })}
    </svg>
  );
}

function MatchCard({ match, losses, showLosses, onWinner }: { match: Match; losses: Record<string, number>; showLosses: boolean; onWinner: (matchId: string, teamId: string) => void }) {
  if (match.bye && !match.teamA && !match.teamB) return null;
  const ready = Boolean(match.teamA && match.teamB);
  const pending = !ready && !match.bye && !match.winnerId;
  return (
    <article className={styles.match}>
      <div className={styles.matchLabel}>{match.label}{match.bye && <span>BYE</span>}</div>
      <TeamSlot team={match.teamA} winner={match.winnerId} ready={ready} losses={losses} showLosses={showLosses} final={match.section === "final"} bye={match.bye} onClick={() => match.teamA && onWinner(match.id, match.teamA.id)} />
      <TeamSlot team={match.teamB} winner={match.winnerId} ready={ready} losses={losses} showLosses={showLosses} final={match.section === "final"} bye={match.bye} onClick={() => match.teamB && onWinner(match.id, match.teamB.id)} />
      <div className={styles.matchState}>{match.bye ? "不戦勝" : match.winnerId ? "確定・変更可" : pending ? "対戦相手確定待ち" : "未確定"}</div>
    </article>
  );
}

function TeamSlot({ team, winner, ready, losses, showLosses, final, bye, onClick }: { team: Match["teamA"]; winner: string | null; ready: boolean; losses: Record<string, number>; showLosses: boolean; final: boolean; bye: boolean; onClick: () => void }) {
  if (!team) return <div className={styles.emptySlot}>{bye ? "BYE" : "未確定"}</div>;
  const isWinner = winner === team.id;
  const lossCount = losses[team.id] ?? 0;
  const status = !winner ? "" : isWinner ? "勝者" : final ? "敗退" : showLosses && lossCount < 2 ? "敗北" : "敗退";
  return <button className={styles.teamSlot + (isWinner ? " " + styles.winner : "") + (winner && !isWinner ? " " + styles.loser : "")} onClick={onClick} disabled={!ready}>{team.name}<span>{status}</span></button>;
}
