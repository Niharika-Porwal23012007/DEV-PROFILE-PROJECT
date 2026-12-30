import { describe, it } from 'node:test';
import assert from 'node:assert';
import { AnalysisService } from '../services/analysisService';

describe('AnalysisService Unit Tests (Section 6 & 11)', () => {
  describe('6.1 Consistency Score Formula', () => {
    it('calculates full points when all targets are satisfied', () => {
      // 1 solve (40 pts) + 1 commit (30 pts) + 60 mins coding target met (30 pts) = 100
      const score = AnalysisService.calculateDailyScore(2, 4, 75, 60);
      assert.strictEqual(score.leetcodePts, 40);
      assert.strictEqual(score.githubPts, 30);
      assert.strictEqual(score.codingPts, 30);
      assert.strictEqual(score.totalScore, 100);
    });

    it('gives partial credit proportional to coding target', () => {
      // 0 solve (0 pts) + 1 commit (30 pts) + 30 mins out of 60 mins target (15 pts) = 45
      const score = AnalysisService.calculateDailyScore(0, 1, 30, 60);
      assert.strictEqual(score.leetcodePts, 0);
      assert.strictEqual(score.githubPts, 30);
      assert.strictEqual(score.codingPts, 15);
      assert.strictEqual(score.totalScore, 45);
    });

    it('returns 0 when no activity occurred', () => {
      const score = AnalysisService.calculateDailyScore(0, 0, 0, 60);
      assert.strictEqual(score.totalScore, 0);
    });
  });

  describe('Streak Calculation with 1 Freeze Day', () => {
    it('maintains streak with continuous scores >= 30', () => {
      const days = [
        { date: '2026-10-22', score: 80 },
        { date: '2026-10-21', score: 70 },
        { date: '2026-10-20', score: 40 },
        { date: '2026-10-19', score: 90 }
      ];
      const result = AnalysisService.calculateStreak(days, 30);
      assert.strictEqual(result.currentStreak, 4);
      assert.strictEqual(result.freezeDaysUsedThisWeek, 0);
    });

    it('allows 1 freeze day per 7-day period without breaking streak', () => {
      const days = [
        { date: '2026-10-22', score: 85 },
        { date: '2026-10-21', score: 0 }, // Freeze day!
        { date: '2026-10-20', score: 60 },
        { date: '2026-10-19', score: 70 }
      ];
      const result = AnalysisService.calculateStreak(days, 30);
      assert.strictEqual(result.currentStreak, 3);
      assert.strictEqual(result.freezeDaysUsedThisWeek, 1);
    });

    it('breaks streak if more than 1 day drops below threshold in same week', () => {
      const days = [
        { date: '2026-10-22', score: 90 },
        { date: '2026-10-21', score: 0 }, // 1st freeze used
        { date: '2026-10-20', score: 10 }, // 2nd low day breaks streak
        { date: '2026-10-19', score: 70 }
      ];
      const result = AnalysisService.calculateStreak(days, 30);
      assert.strictEqual(result.currentStreak, 1);
    });
  });

  describe('6.2 Weakness Analyzer', () => {
    it('identifies under-practiced topics and low medium/hard share', () => {
      const topicData = {
        'Arrays': { total: 40, medium: 20, hard: 5, easy: 15 },
        'Dynamic Programming': { total: 4, medium: 1, hard: 0, easy: 3 },
        'Graphs': { total: 6, medium: 2, hard: 0, easy: 4 }
      };

      const analysis = AnalysisService.analyzeWeaknesses(topicData);
      assert.ok(analysis.weakestTopics.length > 0);
      assert.strictEqual(analysis.weakestTopics[0].topic, 'Dynamic Programming');
    });
  });

  describe('6.3 Spaced Repetition Scheduling', () => {
    it('progresses through 3 -> 7 -> 21 day intervals on pass', () => {
      assert.strictEqual(AnalysisService.getNextReviewInterval(3, true), 7);
      assert.strictEqual(AnalysisService.getNextReviewInterval(7, true), 21);
      assert.strictEqual(AnalysisService.getNextReviewInterval(21, true), 30);
    });

    it('resets interval to 3 days on failure/struggle', () => {
      assert.strictEqual(AnalysisService.getNextReviewInterval(7, false), 3);
      assert.strictEqual(AnalysisService.getNextReviewInterval(21, false), 3);
    });
  });

  describe('6.4 Balance Detector', () => {
    it('detects practice-heavy imbalance when solves rise and build drops > 30%', () => {
      const history: any[] = [];
      for (let i = 0; i < 14; i++) {
        history.push({ date: `2026-10-${i}`, leetcodeSolves: 5, commits: 0, codingSec: 300 });
      }
      for (let i = 14; i < 42; i++) {
        history.push({ date: `2026-09-${i}`, leetcodeSolves: 1, commits: 6, codingSec: 7200 });
      }

      const balance = AnalysisService.detectBalance(history);
      assert.strictEqual(balance.status, 'practice_heavy');
      assert.ok(balance.message.includes('practising a lot but building less'));
    });
  });

  describe('6.7 Interview Readiness Score', () => {
    it('calculates weighted score across all 4 pillars', () => {
      const readiness = AnalysisService.calculateInterviewReadiness({
        easyCount: 40,
        mediumCount: 70,
        hardCount: 15,
        topicsCount: 12,
        streakDays: 14,
        avgConsistencyScore: 85,
        activeRepoCount: 4,
        totalCommits30d: 35
      });

      assert.ok(readiness.overallScore >= 70);
      assert.ok(readiness.overallScore <= 100);
      assert.ok(readiness.difficultyMixScore > 0);
      assert.ok(readiness.topicCoverageScore > 0);
      assert.ok(readiness.consistencyScore > 0);
      assert.ok(readiness.projectActivityScore > 0);
    });
  });

  describe('Struggle Penalty & Fallback Planner Verification', () => {
    it('elevates weakness score when struggle rate is high', () => {
      const topicData = {
        'Dynamic Programming': { total: 10, medium: 5, hard: 2, easy: 3, struggled: 5 },
        'Trees': { total: 10, medium: 5, hard: 2, easy: 3, struggled: 0 }
      };
      const result = AnalysisService.analyzeWeaknesses(topicData);
      assert.strictEqual(result.weakestTopics[0].topic, 'Dynamic Programming');
      assert.ok(result.weakestTopics[0].weaknessScore > result.topicStats[1].weaknessScore);
    });

    it('falls back cleanly to rule-based 3-task plan when no Gemini key is provided', async () => {
      const { PlannerService } = await import('../services/plannerService');
      const plan = await PlannerService.generateDailyPlan({
        weakTopics: ['Dynamic Programming'],
        reviewsDue: ['coin-change'],
        daysSinceLastCommit: { devprofile: 4 },
        goalProgress: { leetcode: 0, commits: 0, codingMin: 0 },
        availableMinutes: 90,
        streak: 5
      }, '');
      assert.strictEqual(plan.source, 'rule-based-fallback');
      assert.strictEqual(plan.tasks.length, 3);
      assert.ok(plan.tasks.every(t => t.reason && t.minutes > 0));
    });

    it('resets freeze allowance across separate 7-day windows and detects longest consecutive run', () => {
      const days = [
        { date: '2026-10-16', score: 80 },
        { date: '2026-10-15', score: 0 },  // freeze in window 0
        { date: '2026-10-14', score: 80 },
        { date: '2026-10-13', score: 80 },
        { date: '2026-10-12', score: 80 },
        { date: '2026-10-11', score: 80 },
        { date: '2026-10-10', score: 80 },
        { date: '2026-10-09', score: 80 },
        { date: '2026-10-08', score: 0 },  // freeze in window 1
        { date: '2026-10-07', score: 80 }
      ];
      const result = AnalysisService.calculateStreak(days, 30);
      assert.strictEqual(result.currentStreak, 8);
      assert.strictEqual(result.longestStreak, 8);
      assert.strictEqual(result.freezeDaysUsedThisWeek, 1);
    });

    it('handles missing calendar date gaps in calculateStreak', () => {
      const days = [
        { date: '2026-10-20', score: 80 },
        { date: '2026-10-15', score: 80 } // 4 missing days between
      ];
      const result = AnalysisService.calculateStreak(days, 30);
      assert.strictEqual(result.currentStreak, 1);
      assert.strictEqual(result.longestStreak, 1);
    });

    it('matches plural Graphs and Trees topic tags in mapSkillGaps', () => {
      const gaps = AnalysisService.mapSkillGaps({ Graphs: 12, Trees: 10 }, {}, {});
      const categories = gaps.map(g => g.category);
      assert.ok(categories.includes('Graphs'));
      assert.ok(categories.includes('Trees'));
    });

    it('converts peak coding hours using the requested timezone', () => {
      // 14:30 UTC is 20:00 IST (Asia/Kolkata)
      const res = AnalysisService.analyzeBestTimes(
        [{ timestamp: '2026-10-20T14:30:00.000Z', durationSec: 3600 }],
        'Asia/Kolkata'
      );
      assert.strictEqual(res.peakHours[0].hour, 20);
      assert.strictEqual(res.peakHours[0].activeMinutes, 60);
    });
  });
});
