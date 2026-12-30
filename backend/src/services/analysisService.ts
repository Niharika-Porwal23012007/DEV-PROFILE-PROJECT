import { db } from '../db/database';

export interface ConsistencyScoreBreakdown {
  date: string;
  leetcodePts: number;
  githubPts: number;
  codingPts: number;
  totalScore: number;
}

export interface WeaknessTopic {
  topic: string;
  totalSolved: number;
  mediumCount: number;
  hardCount: number;
  easyCount: number;
  advancedRatio: number;
  weaknessScore: number; // Higher means weaker
  reason: string;
}

export interface BalanceStatus {
  status: 'balanced' | 'practice_heavy' | 'build_heavy';
  message: string;
  details: {
    recentLeetCodeAvg: number;
    baselineLeetCodeAvg: number;
    recentBuildAvg: number;
    baselineBuildAvg: number;
    leetCodeChangePct: number;
    buildChangePct: number;
  };
}

export interface SkillGapItem {
  category: string;
  practiceSide: string;
  buildSide: string;
  gapType: 'practice_without_project' | 'project_without_practice' | 'aligned';
  message: string;
  recommendation: string;
}

export interface BestTimeInsight {
  peakHours: { hour: number; label: string; activeMinutes: number }[];
  peakDays: { dayIndex: number; dayName: string; activeMinutes: number }[];
  summary: string;
}

export interface InterviewReadiness {
  overallScore: number;
  difficultyMixScore: number;
  topicCoverageScore: number;
  consistencyScore: number;
  projectActivityScore: number;
  whatToImprove: string[];
}

export class AnalysisService {
  /**
   * 6.1 Calculate consistency score (0-100) for a given date
   * LeetCode (>=1 solve): 40 pts
   * GitHub (>=1 commit): 30 pts
   * Coding time target met: 30 pts (partial credit proportional to target)
   */
  static calculateDailyScore(
    solvedCount: number,
    commitsCount: number,
    codingMinutes: number,
    dailyCodingTargetMin = 60
  ): ConsistencyScoreBreakdown {
    const leetcodePts = solvedCount > 0 ? 40 : 0;
    const githubPts = commitsCount > 0 ? 30 : 0;
    const codingRatio = Math.min(1, dailyCodingTargetMin > 0 ? codingMinutes / dailyCodingTargetMin : 0);
    const codingPts = Math.round(codingRatio * 30 * 10) / 10;
    const totalScore = Math.min(100, Math.round((leetcodePts + githubPts + codingPts) * 10) / 10);

    return {
      date: new Date().toISOString().split('T')[0],
      leetcodePts,
      githubPts,
      codingPts,
      totalScore
    };
  }

  /**
   * Calculate current streak with 1 freeze day per 7-day rolling window
   * Streak threshold: score >= 30
   */
  static calculateStreak(scoresChronologicalDesc: { date?: string; score: number }[], threshold = 30): {
    currentStreak: number;
    longestStreak: number;
    freezeDaysUsedThisWeek: number;
  } {
    if (!scoresChronologicalDesc.length) {
      return { currentStreak: 0, longestStreak: 0, freezeDaysUsedThisWeek: 0 };
    }

    const dayDiff = (newerIso?: string, olderIso?: string): number => {
      if (!newerIso || !olderIso) return 1;
      const dNew = new Date(`${newerIso.slice(0, 10)}T00:00:00Z`).getTime();
      const dOld = new Date(`${olderIso.slice(0, 10)}T00:00:00Z`).getTime();
      if (Number.isNaN(dNew) || Number.isNaN(dOld)) return 1;
      return Math.round((dNew - dOld) / (24 * 60 * 60 * 1000));
    };

    // Build chronological ascending list to accurately compute longest consecutive streak
    const asc = [...scoresChronologicalDesc].reverse();
    let longestStreak = 0;
    let running = 0;
    let prevActiveDate: string | undefined;
    for (const item of asc) {
      if (item.score >= threshold) {
        if (!prevActiveDate || dayDiff(item.date, prevActiveDate) === 1) {
          running++;
        } else if (dayDiff(item.date, prevActiveDate) === 0) {
          // Duplicate date entry
        } else {
          running = 1;
        }
        prevActiveDate = item.date;
        if (running > longestStreak) longestStreak = running;
      } else {
        running = 0;
        prevActiveDate = undefined;
      }
    }

    // Current streak walking backwards from newest day with 1 freeze day per 7-day rolling window
    let currentStreak = 0;
    let freezeDaysUsedThisWeek = 0;
    const freezeWindowCounts = new Map<number, number>();
    let calendarOffset = 0;

    for (let i = 0; i < scoresChronologicalDesc.length; i++) {
      const day = scoresChronologicalDesc[i];
      if (i > 0) {
        const gap = dayDiff(scoresChronologicalDesc[i - 1].date, day.date);
        if (gap > 1) {
          // Missing calendar days count as missed days between entries
          for (let m = 1; m < gap; m++) {
            calendarOffset++;
            const win = Math.floor(calendarOffset / 7);
            const used = freezeWindowCounts.get(win) || 0;
            if (used === 0) {
              freezeWindowCounts.set(win, 1);
              if (win === 0) freezeDaysUsedThisWeek = 1;
            } else {
              return { currentStreak, longestStreak: Math.max(longestStreak, currentStreak), freezeDaysUsedThisWeek };
            }
          }
        }
        calendarOffset++;
      }

      const currentWindowIndex = Math.floor(calendarOffset / 7);
      if (day.score >= threshold) {
        currentStreak++;
      } else {
        const usedInWindow = freezeWindowCounts.get(currentWindowIndex) || 0;
        if (usedInWindow === 0) {
          freezeWindowCounts.set(currentWindowIndex, 1);
          if (currentWindowIndex === 0) freezeDaysUsedThisWeek = 1;
        } else {
          break;
        }
      }
    }

    return {
      currentStreak,
      longestStreak: Math.max(longestStreak, currentStreak),
      freezeDaysUsedThisWeek
    };
  }

  /**
   * 6.2 Weakness Analyzer:
   * Compares solved counts per topic with average across topics and evaluates difficulty depth.
   * Topics with volume deficits, low medium/hard share, or high struggle rates are ranked weakest.
   */
  static analyzeWeaknesses(topicData: { [topic: string]: { total: number; medium: number; hard: number; easy: number; struggled?: number } }): {
    weakestTopics: WeaknessTopic[];
    topicStats: WeaknessTopic[];
    averageSolved: number;
  } {
    let topics = Object.keys(topicData || {});

    // Foundational core DSA curriculum to establish baseline if user has no data
    const foundational = [
      'Dynamic Programming',
      'Graphs',
      'Binary Trees',
      'Arrays & Hashing',
      'Two Pointers',
      'Sliding Window',
      'Binary Search',
      'Heap / Priority Queue',
      'Backtracking',
      'Greedy'
    ];

    if (topics.length === 0) {
      const emptyTopicData: typeof topicData = {};
      for (const t of foundational) {
        emptyTopicData[t] = { total: 0, medium: 0, hard: 0, easy: 0, struggled: 0 };
      }
      topicData = emptyTopicData;
      topics = Object.keys(topicData);
    }

    const totalAllSolves = topics.reduce((acc, t) => acc + (topicData[t]?.total || 0), 0);
    const averageSolved = topics.length > 0 ? totalAllSolves / topics.length : 0;

    const list: WeaknessTopic[] = topics.map(topic => {
      const stat = topicData[topic] || { total: 0, medium: 0, hard: 0, easy: 0, struggled: 0 };
      const advCount = (stat.medium || 0) + (stat.hard || 0);
      const advancedRatio = stat.total > 0 ? advCount / stat.total : 0;
      const volumeDeficit = Math.max(0, averageSolved - stat.total);

      // Struggle penalty: if student struggled on problems in this topic
      const struggledCount = stat.struggled || 0;
      const strugglePenalty = stat.total > 0 ? (struggledCount / stat.total) * 6 : 0;

      // Section 6.2 Formula:
      // weakness_score = 1.5 * volume_deficit + 10 * (1 - advanced_ratio) + strugglePenalty
      const weaknessScore = Math.round((volumeDeficit * 1.5 + (1 - advancedRatio) * 10 + strugglePenalty) * 10) / 10;

      let reason = '';
      if (stat.total === 0) {
        reason = `Unpracticed area: 0 problems solved in this foundational interview topic.`;
      } else if (struggledCount > 0 && (struggledCount / stat.total) >= 0.35) {
        reason = `High struggle rate: struggled on ${struggledCount} of ${stat.total} problem(s) (${Math.round((struggledCount / stat.total) * 100)}%).`;
      } else if (stat.total < averageSolved * 0.5) {
        reason = `Significantly under-practiced: only ${stat.total} solved vs ${Math.round(averageSolved)} topic average.`;
      } else if (advancedRatio < 0.3 && stat.total > 0) {
        reason = `Lacks depth: only ${Math.round(advancedRatio * 100)}% are Medium/Hard problems.`;
      } else if (advancedRatio < 0.55) {
        reason = `Moderate coverage with room for harder algorithmic variations.`;
      } else {
        reason = `Solid mastery demonstrated with ${Math.round(advancedRatio * 100)}% Medium/Hard depth.`;
      }

      return {
        topic,
        totalSolved: stat.total,
        mediumCount: stat.medium || 0,
        hardCount: stat.hard || 0,
        easyCount: stat.easy || 0,
        advancedRatio: Math.round(advancedRatio * 100) / 100,
        weaknessScore,
        reason
      };
    });

    // Rank highest weakness score first
    list.sort((a, b) => b.weaknessScore - a.weaknessScore);

    return {
      weakestTopics: list.slice(0, 3),
      topicStats: list,
      averageSolved: Math.round(averageSolved * 10) / 10
    };
  }

  /**
   * Diagnostic helper: collects comprehensive topic stats from snapshots,
   * actual solved problem logs, problem timers, and spaced repetition struggle records.
   */
  static getUserTopicData(userId: string): { [topic: string]: { total: number; medium: number; hard: number; easy: number; struggled: number } } {
    const topicMap: { [topic: string]: { total: number; medium: number; hard: number; easy: number; struggled: number } } = {};

    // 1. Fetch latest snapshot with non-empty topic counts (do not strictly require sync_status = 'success')
    try {
      const snap = db.prepare(`
        SELECT topic_counts_json
        FROM leetcode_snapshots
        WHERE user_id = ? AND topic_counts_json IS NOT NULL AND length(topic_counts_json) > 5
        ORDER BY date DESC
        LIMIT 1
      `).get(userId) as any;

      if (snap?.topic_counts_json) {
        const parsed = JSON.parse(snap.topic_counts_json);
        for (const [topic, counts] of Object.entries<any>(parsed)) {
          topicMap[topic] = {
            total: counts.total || 0,
            medium: counts.medium || 0,
            hard: counts.hard || 0,
            easy: counts.easy || 0,
            struggled: counts.struggled || 0
          };
        }
      }
    } catch (err) {
      console.warn('[AnalysisService] Failed to parse snapshot topic data:', err);
    }

    // 2. Augment / seed from leetcode_solved_problems
    try {
      const solvedProblems = db.prepare(`
        SELECT difficulty, topic_tags, struggled
        FROM leetcode_solved_problems
        WHERE user_id = ?
      `).all(userId) as any[];

      const hasSnapshotData = Object.keys(topicMap).length > 0;

      for (const p of solvedProblems) {
        let tags: string[] = [];
        try {
          tags = JSON.parse(p.topic_tags || '[]');
        } catch (e) {
          tags = [p.topic_tags || 'Algorithms'];
        }
        if (!Array.isArray(tags) || tags.length === 0) {
          tags = ['Algorithms'];
        }

        const diff = p.difficulty || 'Medium';
        const isStruggled = p.struggled === 1 ? 1 : 0;

        for (const tag of tags) {
          if (!topicMap[tag]) {
            topicMap[tag] = { total: 0, medium: 0, hard: 0, easy: 0, struggled: 0 };
          }
          // If no snapshot existed or this tag was not in snapshot, increment counts from solved problem records
          if (!hasSnapshotData || topicMap[tag].total === 0) {
            topicMap[tag].total += 1;
            if (diff === 'Easy') topicMap[tag].easy += 1;
            else if (diff === 'Medium') topicMap[tag].medium += 1;
            else if (diff === 'Hard') topicMap[tag].hard += 1;
          }
          if (isStruggled) {
            topicMap[tag].struggled = (topicMap[tag].struggled || 0) + 1;
          }
        }
      }
    } catch (err) {
      console.warn('[AnalysisService] Failed to augment solved problems:', err);
    }

    // 3. Augment struggle signals from problem_times (>40min or 'Struggled' flag)
    try {
      const problemTagMap = new Map<string, string[]>();
      const solvedRows = db.prepare(`
        SELECT slug, topic_tags
        FROM leetcode_solved_problems
        WHERE user_id = ?
      `).all(userId) as any[];
      for (const sr of solvedRows) {
        try {
          const parsedTags = JSON.parse(sr.topic_tags || '[]');
          if (Array.isArray(parsedTags)) {
            problemTagMap.set(sr.slug, parsedTags);
          }
        } catch {}
      }

      const times = db.prepare(`
        SELECT problem_slug, duration_sec, felt_difficulty
        FROM problem_times
        WHERE user_id = ?
      `).all(userId) as any[];

      for (const t of times) {
        const isStruggle = String(t.felt_difficulty || '').toLowerCase() === 'struggled' || Number(t.duration_sec || 0) > 2400;
        if (!isStruggle) continue;
        const tags = problemTagMap.get(t.problem_slug) || [];
        for (const tag of tags) {
          if (!topicMap[tag]) {
            topicMap[tag] = { total: 0, medium: 0, hard: 0, easy: 0, struggled: 0 };
          }
          topicMap[tag].struggled = (topicMap[tag].struggled || 0) + 1;
        }
      }

      // 4. Augment struggle signals from pending/reset spaced repetition reviews
      const reviews = db.prepare(`
        SELECT problem_slug, interval_days, done_at
        FROM reviews
        WHERE user_id = ? AND done_at IS NULL AND interval_days <= 3
      `).all(userId) as any[];

      for (const r of reviews) {
        const tags = problemTagMap.get(r.problem_slug) || [];
        for (const tag of tags) {
          if (topicMap[tag]) {
            topicMap[tag].struggled = (topicMap[tag].struggled || 0) + 1;
          }
        }
      }
    } catch (e) {}

    return topicMap;
  }

  /**
   * 6.3 Spaced Repetition Scheduling
   * Intervals: 3, 7, 21 days.
   * If failed, reset to 3 days.
   */
  static getNextReviewInterval(currentInterval: number, passed: boolean): number {
    if (!passed) return 3;
    if (currentInterval <= 3) return 7;
    if (currentInterval <= 7) return 21;
    return 30; // Final retention checkpoint
  }

  /**
   * 6.4 Balance Detector
   * Compares last 2 weeks vs previous 4 weeks baseline.
   * Checks for >30% drift between practice (LeetCode) and building (GitHub commits + VS Code hours).
   */
  static detectBalance(
    dailyHistory: { date: string; leetcodeSolves: number; commits: number; codingSec: number }[]
  ): BalanceStatus {
    if (dailyHistory.length < 14) {
      return {
        status: 'balanced',
        message: 'Building baseline activity data...',
        details: {
          recentLeetCodeAvg: 0,
          baselineLeetCodeAvg: 0,
          recentBuildAvg: 0,
          baselineBuildAvg: 0,
          leetCodeChangePct: 0,
          buildChangePct: 0
        }
      };
    }

    const recent14 = dailyHistory.slice(0, 14);
    const baseline28 = dailyHistory.slice(14, 42);

    const calcAvgs = (slice: typeof dailyHistory) => {
      const len = Math.max(1, slice.length);
      const lcTotal = slice.reduce((acc, d) => acc + (d.leetcodeSolves || 0), 0);
      const buildTotal = slice.reduce((acc, d) => acc + (d.commits || 0) + (d.codingSec || 0) / 3600, 0);
      return { lcAvg: lcTotal / len, buildAvg: buildTotal / len };
    };

    const recent = calcAvgs(recent14);
    const baseline = calcAvgs(baseline28.length > 0 ? baseline28 : recent14);

    const leetCodeChangePct = baseline.lcAvg > 0
      ? Math.round(((recent.lcAvg - baseline.lcAvg) / baseline.lcAvg) * 100)
      : 0;

    const buildChangePct = baseline.buildAvg > 0
      ? Math.round(((recent.buildAvg - baseline.buildAvg) / baseline.buildAvg) * 100)
      : 0;

    if (leetCodeChangePct >= 25 && buildChangePct <= -25) {
      return {
        status: 'practice_heavy',
        message: 'You are practising a lot but building less. Consider shipping project features or committing your recent local code.',
        details: {
          recentLeetCodeAvg: Math.round(recent.lcAvg * 10) / 10,
          baselineLeetCodeAvg: Math.round(baseline.lcAvg * 10) / 10,
          recentBuildAvg: Math.round(recent.buildAvg * 10) / 10,
          baselineBuildAvg: Math.round(baseline.buildAvg * 10) / 10,
          leetCodeChangePct,
          buildChangePct
        }
      };
    }

    if (buildChangePct >= 25 && leetCodeChangePct <= -25) {
      return {
        status: 'build_heavy',
        message: 'You are building a lot but LeetCode practice has slowed down. Maintain your problem solving habit with 1 daily medium problem.',
        details: {
          recentLeetCodeAvg: Math.round(recent.lcAvg * 10) / 10,
          baselineLeetCodeAvg: Math.round(baseline.lcAvg * 10) / 10,
          recentBuildAvg: Math.round(recent.buildAvg * 10) / 10,
          baselineBuildAvg: Math.round(baseline.buildAvg * 10) / 10,
          leetCodeChangePct,
          buildChangePct
        }
      };
    }

    return {
      status: 'balanced',
      message: 'Great balance between algorithmic practice and project building!',
      details: {
        recentLeetCodeAvg: Math.round(recent.lcAvg * 10) / 10,
        baselineLeetCodeAvg: Math.round(baseline.lcAvg * 10) / 10,
        recentBuildAvg: Math.round(recent.buildAvg * 10) / 10,
        baselineBuildAvg: Math.round(baseline.buildAvg * 10) / 10,
        leetCodeChangePct,
        buildChangePct
      }
    };
  }

  /**
   * 6.5 Skill-Gap Map
   * Compare topics practiced (LeetCode) with languages/technologies used in repositories and VS Code.
   */
  static mapSkillGaps(
    leetcodeTopics: { [topic: string]: number },
    projectLanguages: { [lang: string]: number },
    editorTimeByLang: { [lang: string]: number }
  ): SkillGapItem[] {
    const gaps: SkillGapItem[] = [];

    // Check algorithmic topics without repository demonstration (supports singular & plural tag variants)
    const dsaTopics: Array<{ label: string; keys: string[] }> = [
      { label: 'Graphs', keys: ['Graphs', 'Graph'] },
      { label: 'Dynamic Programming', keys: ['Dynamic Programming'] },
      { label: 'Trie', keys: ['Trie', 'Tries'] },
      { label: 'Backtracking', keys: ['Backtracking'] },
      { label: 'Trees', keys: ['Trees', 'Tree', 'Binary Tree'] }
    ];
    for (const dsaObj of dsaTopics) {
      const count = dsaObj.keys.reduce((acc, k) => acc + (leetcodeTopics[k] || 0), 0);
      const dsa = dsaObj.label;
      if (count >= 8) {
        gaps.push({
          category: dsa,
          practiceSide: `${count} problems solved`,
          buildSide: 'No dedicated project implementation',
          gapType: 'practice_without_project',
          message: `Strong algorithmic mastery in ${dsa} (${count} problems), but no project repo showcases its real-world implementation.`,
          recommendation: `Build a small utility or visualization app implementing ${dsa} algorithms to showcase on GitHub.`
        });
      }
    }

    // Check project languages with zero practice problems
    const prominentBuildLangs = Object.keys(projectLanguages).filter(l => projectLanguages[l] > 1);
    for (const lang of prominentBuildLangs) {
      const editorSeconds = editorTimeByLang[lang] || 0;
      if (editorSeconds > 3600 * 5) {
        gaps.push({
          category: lang,
          practiceSide: 'Few or no LeetCode solutions in this language',
          buildSide: `${projectLanguages[lang]} repositories, ${Math.round(editorSeconds / 3600)}h in VS Code`,
          gapType: 'project_without_practice',
          message: `${lang} is heavily used in your projects (${Math.round(editorSeconds / 3600)} hrs), but LeetCode practice is mainly in other languages.`,
          recommendation: `Solve 3-5 standard data structure problems in ${lang} to ensure interview fluency in your primary build language.`
        });
      }
    }

    if (gaps.length === 0) {
      gaps.push({
        category: 'Full Stack DSA',
        practiceSide: 'Active LeetCode coverage',
        buildSide: 'Active project repositories',
        gapType: 'aligned',
        message: 'Your practical projects and algorithm practice are well synchronized.',
        recommendation: 'Continue building end-to-end features while maintaining streak.'
      });
    }

    return gaps;
  }

  /**
   * 6.6 Best-Time Insights
   * Group sessions and commit timestamps by hour and weekday (user timezone).
   */
  static analyzeBestTimes(
    sessionTimestamps: { timestamp: string; durationSec: number }[],
    timezone = 'Asia/Kolkata'
  ): BestTimeInsight {
    const hourBuckets = new Array(24).fill(0);
    const dayBuckets = new Array(7).fill(0);
    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

    let formatter: Intl.DateTimeFormat | null = null;
    try {
      formatter = new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
        hour: 'numeric',
        hour12: false,
        weekday: 'long'
      });
    } catch {
      formatter = null;
    }

    for (const s of sessionTimestamps) {
      const d = new Date(s.timestamp);
      if (Number.isNaN(d.getTime())) continue;
      let hour = d.getUTCHours();
      let day = d.getUTCDay();

      if (formatter) {
        const parts = formatter.formatToParts(d);
        const hPart = parts.find(p => p.type === 'hour')?.value;
        const wPart = parts.find(p => p.type === 'weekday')?.value;
        if (hPart !== undefined) {
          const parsedHour = parseInt(hPart, 10);
          hour = parsedHour === 24 ? 0 : parsedHour;
        }
        if (wPart) {
          const idx = dayNames.indexOf(wPart);
          if (idx !== -1) day = idx;
        }
      }

      const minutes = Math.round(s.durationSec / 60);
      hourBuckets[hour] += minutes;
      dayBuckets[day] += minutes;
    }

    const peakHours = hourBuckets
      .map((min, hour) => {
        const h12 = hour % 12 === 0 ? 12 : hour % 12;
        const ampm = hour < 12 ? 'AM' : 'PM';
        return {
          hour,
          label: `${h12}:00 ${ampm}`,
          activeMinutes: min
        };
      })
      .sort((a, b) => b.activeMinutes - a.activeMinutes)
      .slice(0, 3);

    const peakDays = dayBuckets
      .map((min, dayIndex) => ({
        dayIndex,
        dayName: dayNames[dayIndex],
        activeMinutes: min
      }))
      .sort((a, b) => b.activeMinutes - a.activeMinutes)
      .slice(0, 3);

    const topHour = peakHours[0]?.label || 'Evening';
    const topDay = peakDays[0]?.dayName || 'Weekday';
    const summary = `Your peak coding concentration occurs on ${topDay}s around ${topHour}.`;

    return {
      peakHours,
      peakDays,
      summary
    };
  }

  /**
   * 6.7 Interview-Readiness Score (Estimate)
   * Formula:
   * Difficulty mix: 30%
   * Topic coverage: 25%
   * Consistency: 25%
   * Project activity: 20%
   */
  static calculateInterviewReadiness(stats: {
    easyCount: number;
    mediumCount: number;
    hardCount: number;
    topicsCount: number;
    streakDays: number;
    avgConsistencyScore: number;
    activeRepoCount: number;
    totalCommits30d: number;
  }): InterviewReadiness {
    const totalProblems = stats.easyCount + stats.mediumCount + stats.hardCount;

    // Difficulty mix (30 pts): target is healthy proportion of Medium (>=60%) and Hard (>=10%)
    const medHardTotal = stats.mediumCount + stats.hardCount * 2;
    const diffMixRatio = totalProblems > 0 ? Math.min(1, medHardTotal / Math.max(100, totalProblems)) : 0;
    const difficultyMixScore = Math.round(diffMixRatio * 30);

    // Topic coverage (25 pts): target is >=12 major DSA topics covered
    const topicRatio = Math.min(1, stats.topicsCount / 14);
    const topicCoverageScore = Math.round(topicRatio * 25);

    // Consistency (25 pts): streak + 30-day consistency
    const consistencyRatio = Math.min(1, (stats.avgConsistencyScore / 100) * 0.7 + (Math.min(30, stats.streakDays) / 30) * 0.3);
    const consistencyScore = Math.round(consistencyRatio * 25);

    // Project activity (20 pts): active repos and commits
    const projectRatio = Math.min(1, (Math.min(5, stats.activeRepoCount) / 5) * 0.5 + (Math.min(40, stats.totalCommits30d) / 40) * 0.5);
    const projectActivityScore = Math.round(projectRatio * 20);

    const overallScore = difficultyMixScore + topicCoverageScore + consistencyScore + projectActivityScore;

    const whatToImprove: string[] = [];
    if (difficultyMixScore < 20) {
      whatToImprove.push(`Increase Medium & Hard problem solves (currently ${stats.mediumCount} Med, ${stats.hardCount} Hard) to strengthen algorithmic depth.`);
    }
    if (topicCoverageScore < 18) {
      whatToImprove.push(`Broaden DSA topics (currently ${stats.topicsCount}/14 core topics touched). Expand into Dynamic Programming, Graphs, and Tries.`);
    }
    if (consistencyScore < 18) {
      whatToImprove.push(`Maintain daily consistency: aim for a 14+ day streak without relying on freeze days.`);
    }
    if (projectActivityScore < 14) {
      whatToImprove.push(`Ship regular commits to your GitHub projects (at least 3-4 commits per week across active repositories).`);
    }

    if (whatToImprove.length === 0) {
      whatToImprove.push('Outstanding profile metrics across all 4 pillars. Keep up the high standard!');
    }

    return {
      overallScore,
      difficultyMixScore,
      topicCoverageScore,
      consistencyScore,
      projectActivityScore,
      whatToImprove
    };
  }
}
