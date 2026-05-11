import { useState, useEffect, useCallback, useRef } from "react";
import {
  Container, Title, Text, Button, Card, Group, Badge, Stack,
  Progress, TextInput, Textarea, NumberInput, ActionIcon,
  Paper, Box,
} from "@mantine/core";
import {
  IconArrowLeft, IconSettings, IconRefresh, IconReload,
} from "@tabler/icons-react";
import { getVocabStats, getDailyTasks, reviewWord, saveSession, updateVocabSettings, resetVocabSession } from "../services/vocab.service";
import { VocabWord } from "../types/vocab.types";
import { getPageById } from "@/features/page/services/page-service";

const CATEGORY_COLORS: Record<string, string> = {
  "还没学习": "gray", "一轮掌握": "blue", "二轮掌握": "green", "三轮掌握": "yellow", "太熟悉": "red",
};

interface WordDetail {
  cn: string; en: string; examples: string[]; collocations: string[]; root: string;
}

export default function VocabReview({ onClose }: { onClose: () => void }) {
  const [stats, setStats] = useState<Record<string, number>>({});
  const [total, setTotal] = useState(0);
  const [due, setDue] = useState(0);
  const [words, setWords] = useState<VocabWord[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [currentRound, setCurrentRound] = useState(1);
  const [dailyNew, setDailyNew] = useState(50);
  const [showSettings, setShowSettings] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [selectedAction, setSelectedAction] = useState("");
  const [userNotes, setUserNotes] = useState("");
  const [userMeaning, setUserMeaning] = useState("");
  const [done, setDone] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [wordDetail, setWordDetail] = useState<WordDetail | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // kaoyan-english session state
  const [round1Results, setRound1Results] = useState<Record<string, string>>({});
  const [round2WordIds, setRound2WordIds] = useState<string[]>([]);
  const [sesStats, setSesStats] = useState({ known: 0, unknown: 0, mastered: 0 });
  const round1ResultsRef = useRef(round1Results);
  round1ResultsRef.current = round1Results;
  const sesStatsRef = useRef(sesStats);
  sesStatsRef.current = sesStats;

  const currentWord = words[currentIndex] || null;
  const isRound2 = currentRound === 2;

  const persistSession = useCallback(async (
    r: number, i: number, r1: Record<string, string>, r2: string[], st: { known: number; unknown: number; mastered: number },
  ) => {
    try {
      await saveSession({ currentRound: r, currentIndex: i, round1Results: r1, round2WordIds: r2, stats: st });
    } catch { /* ignore */ }
  }, []);

  const loadData = useCallback(async () => {
    try {
      const s = await getVocabStats();
      setStats(s.categories);
      setTotal(s.total);
      setDue(s.due);
      const tasks = await getDailyTasks();
      setDailyNew(tasks.settings.dailyNewWords);
      setWords(tasks.words || []);
      if (tasks.done || !tasks.words?.length) {
        setDone(true); return;
      }
      setCurrentRound(tasks.round);
      setCurrentIndex(tasks.currentIndex || 0);
      setRound1Results(tasks.round1Results || {});
      setRound2WordIds(tasks.round2WordIds || []);
      setSesStats(tasks.stats || { known: 0, unknown: 0, mastered: 0 });
      setRevealed(false);
      setSelectedAction("");
      setFeedback(null);
      setDone(false);
      setWordDetail(null);
    } catch (e) {
      console.error("Vocab load error:", e);
    }
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  // Parse word detail from page content (like kaoyan-english's word data)
  const parseDetail = useCallback((page: any): WordDetail => {
    const result: WordDetail = { cn: "", en: "", examples: [], collocations: [], root: "" };
    if (!page?.content) return result;
    // Handle nested doc structure: content → paragraph → nested doc → real nodes
    let nodes = page.content.content;
    if (nodes?.length === 1 && nodes[0].type === "paragraph" && nodes[0].content?.type === "doc") {
      nodes = nodes[0].content.content; // unwrap nested doc
    }
    if (!Array.isArray(nodes)) return result;

    const getText = (n: any): string => {
      if (!n) return "";
      if (n.type === "text") return n.text || "";
      if (n.content && Array.isArray(n.content)) return n.content.map(getText).join("");
      return "";
    };

    let inExamples = false, inCollocations = false;
    for (const node of nodes) {
      const text = getText(node);
      if (node.type === "paragraph") {
        if (text.includes("🇨🇳")) result.cn = text.replace(/🇨🇳\s*/, "").trim();
        else if (text.includes("🇬🇧")) result.en = text.replace(/🇬🇧\s*/, "").trim();
        else if (text.includes("📐")) result.root = text.replace(/📐\s*/, "").trim();
      } else if (node.type === "heading") {
        inExamples = text.includes("例句");
        inCollocations = !inExamples && text.includes("搭配");
      } else if (node.type === "bulletList") {
        const items = getBulletListText(node);
        if (inCollocations) result.collocations.push(...items);
      } else if (node.type === "blockquote") {
        if (inExamples) result.examples.push(getText(node));
      }
    }
    return result;
  }, []);

  function getBulletListText(node: any): string[] {
    const items: string[] = [];
    if (node.content) {
      for (const li of node.content) {
        if (li.type === "listItem") {
          const text = li.content?.map((p: any) =>
            p.content?.map((n: any) => n.text || "").join("") || ""
          ).join("") || "";
          if (text) items.push(text);
        }
      }
    }
    return items;
  }

  const revealAnswer = useCallback(async () => {
    setRevealed(true);
    if (currentWord) {
      try {
        const page = await getPageById({ pageId: currentWord.id });
        setWordDetail(parseDetail(page));
      } catch { setWordDetail(null); }
      setUserNotes(currentWord.userNotes || "");
      setUserMeaning(currentWord.userMeaning || "");
    }
  }, [currentWord, parseDetail]);

  // Call API to submit review (kaoyan-english: immediate for unknown/mastered in R1, all in R2)
  const submitReview = useCallback(async (action: string) => {
    if (!currentWord || submitting) return;
    const known = action === "known" || action === "mastered";
    const mastered = action === "mastered";
    setSubmitting(true);

    try {
      const r = await reviewWord(currentWord.id, { known, mastered, userNotes, userMeaning });

      if (mastered) {
        setSesStats(s => ({ ...s, mastered: s.mastered + 1 }));
        setFeedback("🎓 已掌握！");
      } else if (known) {
        setSesStats(s => ({ ...s, known: s.known + 1 }));
        setFeedback(`✅ 认识！${r.category}`);
      } else {
        setSesStats(s => ({ ...s, unknown: s.unknown + 1 }));
        setFeedback("😕 已标记为不认识");
      }
    } catch (e) {
      console.error("Review error:", e);
    }
    setSubmitting(false);
    setRevealed(false);
    setSelectedAction("");
    setWordDetail(null);
    setUserNotes("");
    setUserMeaning("");
  }, [currentWord, userNotes, userMeaning, submitting]);

  // Round 1: known → save to round1Results; unknown/mastered → API now
  const handleRound1Action = useCallback(async (action: string) => {
    if (!currentWord) return;
    setSelectedAction(action);

    await revealAnswer();

    if (action === "known") {
      // Save to round1Results, no API call yet
      setRound1Results(prev => ({ ...prev, [currentWord.id]: "known" }));
      setFeedback("✅ 认识！进入第二轮确认");
      // Persist session after brief delay
      setTimeout(() => {
        const r1 = { ...round1ResultsRef.current, [currentWord.id]: "known" };
        persistSession(1, currentIndex + 1, r1, round2WordIds, sesStatsRef.current);
      }, 50);
    } else {
      // unknown or mastered: API call now
      await submitReview(action);
      if (action === "unknown") {
        setRound1Results(prev => ({ ...prev, [currentWord.id]: "unknown" }));
      } else {
        setRound1Results(prev => ({ ...prev, [currentWord.id]: "mastered" }));
      }
      // Persist session
      setTimeout(() => {
        const r1 = { ...round1ResultsRef.current, [currentWord.id]: action === "unknown" ? "unknown" : "mastered" };
        persistSession(1, currentIndex + 1, r1, round2WordIds, sesStatsRef.current);
      }, 50);
    }

    // Clear state for next word
    setRevealed(false); setSelectedAction(""); setWordDetail(null);
    setUserNotes(""); setUserMeaning("");
  }, [currentWord, revealAnswer, submitReview, currentIndex, round2WordIds, persistSession]);

  // Round 2: all actions call API
  const handleRound2Action = useCallback(async (action: string) => {
    if (!currentWord || submitting) return;
    setSelectedAction(action);
    setSubmitting(true);

    await submitReview(action);

    setSubmitting(false);
    setRevealed(false); setSelectedAction(""); setWordDetail(null);
    setUserNotes(""); setUserMeaning("");
  }, [currentWord, submitReview, submitting]);

  // Move to next word
  const nextWord = useCallback(async () => {
    if (currentIndex + 1 >= words.length) {
      // End of current round
      if (currentRound === 1) {
        // Start Round 2 with words marked "known"
        const knownIds = words.filter(w => round1Results[w.id] === "known").map(w => w.id);
        if (knownIds.length > 0) {
          setCurrentRound(2);
          setCurrentIndex(0);
          setRound2WordIds(knownIds);
          setRevealed(false); setSelectedAction(""); setFeedback(null); setWordDetail(null);
          await persistSession(2, 0, round1Results, knownIds, sesStats);
        } else {
          setDone(true);
          await resetVocabSession();
        }
      } else {
        setDone(true);
        await resetVocabSession();
      }
    } else {
      setCurrentIndex(i => i + 1);
      setRevealed(false); setSelectedAction(""); setFeedback(null); setWordDetail(null);
      // Persist on move
      const nextIdx = currentIndex + 1;
      await persistSession(currentRound, nextIdx, round1Results, round2WordIds, sesStats);
    }
  }, [currentIndex, currentRound, words, round1Results, round2WordIds, sesStats, persistSession]);

  const prevWord = useCallback(async () => {
    if (currentIndex > 0) {
      setCurrentIndex(i => i - 1);
      setRevealed(false); setSelectedAction(""); setFeedback(null); setWordDetail(null);
      await persistSession(currentRound, currentIndex - 1, round1Results, round2WordIds, sesStats);
    }
  }, [currentIndex, currentRound, round1Results, round2WordIds, sesStats, persistSession]);

  const saveSettings = useCallback(async () => {
    await updateVocabSettings({ dailyNewWords: dailyNew });
    setShowSettings(false);
    loadData();
  }, [dailyNew, loadData]);

  const resetSession = useCallback(async () => {
    await resetVocabSession();
    setDone(false);
    setSesStats({ known: 0, unknown: 0, mastered: 0 });
    loadData();
  }, [loadData]);

  const progress = words.length ? Math.round((currentIndex / words.length) * 100) : 0;

  // Round 2: filter words to only known ones for display
  const displayIndex = isRound2
    ? round2WordIds.indexOf(currentWord?.id || "")
    : currentIndex;
  const displayTotal = isRound2 ? round2WordIds.length : words.length;
  const displayCurrent = displayIndex >= 0 ? displayIndex + 1 : 1;

  // Auto-reveal in Round 2
  useEffect(() => {
    if (isRound2 && currentWord && !revealed) {
      revealAnswer();
    }
  }, [isRound2, currentWord]);

  return (
    <Container size="sm" py="xl">
      {/* Header */}
      <Group justify="space-between" mb="md" pb="sm" style={{ borderBottom: "1px solid #eee" }}>
        <Group gap="sm">
          <ActionIcon variant="subtle" color="gray" onClick={onClose}>
            <IconArrowLeft size={18} />
          </ActionIcon>
          <Title order={4} style={{ fontFamily: "serif" }}>📖 单词复习</Title>
          {!done && words.length > 0 && (
            <>
              <Badge color="blue" variant="light">{displayCurrent}/{displayTotal}</Badge>
              <Badge color="orange" variant="light">第{currentRound}轮</Badge>
            </>
          )}
          {due > 0 && <Badge color="red" variant="light">{due}个待复习</Badge>}
        </Group>
        <ActionIcon variant="subtle" color="gray" onClick={() => setShowSettings(!showSettings)}>
          <IconSettings size={18} />
        </ActionIcon>
      </Group>

      {/* Stats bar */}
      <Group gap="xs" mb="md" grow>
        {Object.entries(stats).map(([cat, count]) => (
          <Paper key={cat} ta="center" py="xs" px={4} withBorder radius="md" style={{ flex: 1, minWidth: 60 }}>
            <Text size="lg" fw={700} c={CATEGORY_COLORS[cat] || "gray"}>{count}</Text>
            <Text size="xs" c="dimmed">{cat}</Text>
          </Paper>
        ))}
      </Group>

      {/* Progress */}
      {!done && words.length > 0 && (
        <Progress value={progress} size="sm" mb="md" radius="xl" color="blue" />
      )}

      {/* Session stats in-progress */}
      {!done && words.length > 0 && (
        <Group gap="xs" mb="sm" justify="center">
          <Text size="xs" c="green">认识 {sesStats.known}</Text>
          <Text size="xs" c="red">不认识 {sesStats.unknown}</Text>
          <Text size="xs" c="yellow">已掌握 {sesStats.mastered}</Text>
        </Group>
      )}

      {/* Settings */}
      {showSettings && (
        <Paper p="md" withBorder mb="md" radius="md">
          <Group gap="sm" wrap="nowrap">
            <Text size="sm" c="dimmed" style={{ whiteSpace: "nowrap" }}>每日新词</Text>
            <NumberInput value={dailyNew} onChange={(v) => setDailyNew(Number(v) || 50)} min={1} max={500} size="sm" style={{ width: 80 }} />
            <Button size="sm" onClick={saveSettings}>保存</Button>
          </Group>
        </Paper>
      )}

      {/* Feedback */}
      {feedback && (
        <Text size="sm" ta="center" c="dimmed" mb="sm">{feedback}</Text>
      )}

      {/* Done state */}
      {done && (
        <Card withBorder radius="lg" ta="center" py="xl">
          <Text size="3rem" mb="md">🎉</Text>
          <Title order={3} mb="xs" style={{ fontFamily: "serif" }}>今日任务完成</Title>
          <Text size="sm" c="dimmed" mb="lg">
            认识 {sesStats.known} · 不认识 {sesStats.unknown} · 已掌握 {sesStats.mastered}
          </Text>
          <Group justify="center" gap="sm">
            <Button variant="light" leftSection={<IconRefresh size={16} />} onClick={loadData}>刷新</Button>
            <Button variant="light" leftSection={<IconReload size={16} />} onClick={resetSession}>重新开始</Button>
          </Group>
        </Card>
      )}

      {/* Word card */}
      {!done && currentWord && (
        <Card withBorder radius="lg" p={0}>
          {/* Badges */}
          <Group justify="space-between" px="lg" pt="md">
            {!currentWord.isNew && currentWord.status && currentWord.status !== "new" ? (
              <Badge color="yellow" variant="light">
                {currentWord.status === "mastered" ? "太熟悉" : currentWord.status === "learning" ? "一轮掌握" : currentWord.status === "review" ? currentWord.reviewCount >= 3 ? "三轮掌握" : currentWord.reviewCount >= 2 ? "二轮掌握" : "一轮掌握" : currentWord.status}
              </Badge>
            ) : <Box />}
            <Group gap="xs">
              {currentWord.forgetCount > 0 && <Badge color="red" variant="light">忘{currentWord.forgetCount}次</Badge>}
              <Badge color="orange" variant="light">第{currentWord.reviewCount || 0}次</Badge>
            </Group>
          </Group>

          {/* Word title */}
          <Box ta="center" py="xl">
            <Text style={{ fontSize: "3.5rem", fontWeight: 900, fontFamily: "serif", letterSpacing: "0.02em" }}>
              {currentWord.title}
            </Text>
          </Box>

          {/* Round 1: input → reveal → action */}
          {!isRound2 && !revealed && (
            <Stack px="xl" pb="xl" align="center" gap="md">
              <TextInput
                placeholder="输入释义…"
                value={userMeaning}
                onChange={(e) => setUserMeaning(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && (async () => {
                  await revealAnswer();
                })()}
                style={{ width: "100%", maxWidth: 380 }}
                styles={{ input: { textAlign: "center" } }}
              />
              <Button size="lg" fullWidth style={{ maxWidth: 280 }} onClick={revealAnswer}>
                👁 显示答案
              </Button>
            </Stack>
          )}

          {/* Round 1 revealed + action buttons */}
          {!isRound2 && revealed && !selectedAction && (
            <Stack px="xl" pb="xl" gap="md">
              {wordDetail && (
                <Paper p="md" bg="gray.0" radius="md">
                  {wordDetail.cn && <Text size="lg" fw={500} mb="xs">{wordDetail.cn}</Text>}
                  {wordDetail.en && <Text size="sm" c="dimmed" fs="italic" mb="sm">{wordDetail.en}</Text>}
                  {wordDetail.examples.length > 0 && (
                    <>
                      <Text size="xs" c="orange" fw={600} tt="uppercase" mb={4}>例句</Text>
                      {wordDetail.examples.map((ex, i) => (
                        <Text key={i} size="sm" c="dimmed" mb={4} pl="md" style={{ borderLeft: "2px solid #dee2e6" }}>{ex}</Text>
                      ))}
                    </>
                  )}
                  {wordDetail.collocations.length > 0 && (
                    <Text size="sm" c="dimmed" mt="xs"><Text span size="xs" c="yellow" fw={600}>搭配 </Text>{wordDetail.collocations.join(" · ")}</Text>
                  )}
                  {wordDetail.root && <Text size="xs" c="dimmed" mt="xs">{wordDetail.root}</Text>}
                </Paper>
              )}
              <Textarea placeholder="添加备注…" value={userNotes} onChange={(e) => setUserNotes(e.target.value)} rows={2} autosize />
              <Group grow gap="xs">
                {[
                  { key: "unknown", label: "😕 不认识", color: "red" },
                  { key: "known", label: "😊 认识", color: "green" },
                  { key: "mastered", label: "🎓 太熟悉", color: "yellow" },
                ].map(({ key, label, color }) => (
                  <Button key={key} variant="light" color={color} onClick={() => handleRound1Action(key)}>
                    {label}
                  </Button>
                ))}
              </Group>
              <Text size="xs" c="dimmed" ta="center">不认识/太熟悉会立即生效，认识会进入第二轮确认</Text>
            </Stack>
          )}

          {/* Round 2: meaning auto-shown, 3 buttons all call API */}
          {isRound2 && revealed && (
            <Stack px="xl" pb="xl" gap="md">
              {wordDetail && (
                <Paper p="md" bg="gray.0" radius="md">
                  {wordDetail.cn && <Text size="lg" fw={500} mb="xs">{wordDetail.cn}</Text>}
                  {wordDetail.en && <Text size="sm" c="dimmed" fs="italic" mb="sm">{wordDetail.en}</Text>}
                  {wordDetail.examples.length > 0 && (
                    <>
                      <Text size="xs" c="orange" fw={600} tt="uppercase" mb={4}>例句</Text>
                      {wordDetail.examples.map((ex, i) => (
                        <Text key={i} size="sm" c="dimmed" mb={4} pl="md" style={{ borderLeft: "2px solid #dee2e6" }}>{ex}</Text>
                      ))}
                    </>
                  )}
                  {wordDetail.collocations.length > 0 && <Text size="sm" c="dimmed" mt="xs"><Text span size="xs" c="yellow" fw={600}>搭配 </Text>{wordDetail.collocations.join(" · ")}</Text>}
                  {wordDetail.root && <Text size="xs" c="dimmed" mt="xs">{wordDetail.root}</Text>}
                </Paper>
              )}
              <Textarea placeholder="添加备注…" value={userNotes} onChange={(e) => setUserNotes(e.target.value)} rows={2} autosize />
              <Group grow gap="xs">
                {[
                  { key: "unknown", label: "😕 不认识", color: "red" },
                  { key: "known", label: "😊 认识", color: "green" },
                  { key: "mastered", label: "🎓 太熟悉", color: "yellow" },
                ].map(({ key, label, color }) => (
                  <Button key={key} variant={selectedAction === key ? "filled" : "light"} color={color}
                    onClick={() => handleRound2Action(key)} loading={submitting && selectedAction === key}>
                    {label}
                  </Button>
                ))}
              </Group>
            </Stack>
          )}

          {/* Navigation */}
          {!done && (revealed || feedback) && (
            <Group justify="center" pb="md" gap="md">
              <Button variant="subtle" size="xs" onClick={prevWord} disabled={currentIndex === 0}>
                ← 上一词
              </Button>
              <Button variant="subtle" size="xs" onClick={nextWord}>
                下一词 →
              </Button>
            </Group>
          )}
        </Card>
      )}
    </Container>
  );
}
