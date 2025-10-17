import React, { useMemo, useRef, useState } from 'react';
import { Button, Card, Input, Space, Tag, Typography, message, List } from 'antd';
import { SendOutlined } from '@ant-design/icons';
import './app.css';

import TopAgentProgress from './components/TopAgentProgress';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

const { Title, Paragraph, Text } = Typography;

type EventType =
  | 'plan_start' | 'plan_delta' | 'plan_end'
  | 'agent_start' | 'agent_delta' | 'agent_step' | 'agent_end'
  | 'final_start' | 'final_delta' | 'final_end'
  | 'chat_start' | 'chat_delta' | 'chat_end'
  | 'error';

interface WsMsg { type: EventType; data: any }

interface AgentState {
  name: string;
  stage?: string;
  percent?: number;
  timeline: { text: string; ts: number }[];
  payload?: any;
  startedAt?: number;
  endedAt?: number;
  ok?: boolean;
  search_queries?: string[];
  sources?: { site: string; url: string; note?: string }[];
  step_conclusion?: string;
  narrationBuffer?: string;
}

type ChatMsg = { role: 'user'|'assistant', text: string };

export default function App() {
  /** ---------------- assistant 占位去重/合并 ---------------- */
  const streamKindRef = useRef<null | 'final' | 'chat'>(null);
  const ensureAssistantSlot = (msgs: { role:'user'|'assistant'; text:string }[]) => {
    const cp = [...msgs];
    const last = cp[cp.length - 1];
    if (!last || last.role !== 'assistant') {
      cp.push({ role: 'assistant', text: '' });
    }
    return cp;
  };
  const [chat, setChat] = useState<ChatMsg[]>([]);
  const beginAssistantStream = (kind: 'final'|'chat') => {
    setChat(prev => ensureAssistantSlot(prev));
    streamKindRef.current = kind;
  };
  const appendAssistantDelta = (chunk: string) => {
    setChat(prev => {
      const cp = ensureAssistantSlot(prev);
      cp[cp.length - 1] = { role: 'assistant', text: cp[cp.length - 1].text + String(chunk || '') };
      return cp;
    });
  };
  const endAssistantStream = () => {
    setChat(prev => {
      const cp = [...prev];
      const last = cp[cp.length - 1];
      if (last && last.role === 'assistant' && (!last.text || !last.text.trim())) cp.pop();
      return cp;
    });
    streamKindRef.current = null;
  };

  /** ---------------- busy 用“活动流集合”统一管理 ---------------- */
  const [busy, setBusy] = useState(false);
  const activeStreamsRef = useRef(new Set<'final' | 'chat'>());
  const beginStream = (kind: 'final' | 'chat') => {
    if (!activeStreamsRef.current.has(kind)) {
      activeStreamsRef.current.add(kind);
      setBusy(true);
    }
  };
  const endStream = (kind?: 'final' | 'chat') => {
    if (kind) activeStreamsRef.current.delete(kind);
    else activeStreamsRef.current.clear();
    setBusy(activeStreamsRef.current.size > 0);
  };

  /** ---------------- 其它状态 ---------------- */
  const [connected, setConnected] = useState(false);
  const [started, setStarted] = useState(false);
  const [planActive, setPlanActive] = useState(false);        // 父流程是否在跑
  const [planText, setPlanText] = useState('');               // 只为调试/可视化，页面未用到
  const [plannedAgents, setPlannedAgents] = useState<string[]>([]);
  const [agents, setAgents] = useState<Record<string, AgentState>>({});
  const [followup, setFollowup] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const firstPendingRef = useRef<string | null>(null);

  /** ---------------- 建立/复用 WS；第一次发送当做 user_query ---------------- */
  const ensureWsAndSend = (firstText: string) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'user_turn', text: firstText }));
      return;
    }
    const ws = new WebSocket('ws://localhost:8000/ws');
    wsRef.current = ws;
    firstPendingRef.current = firstText;

    // 重置页面状态
    setPlanText('');
    setAgents({});
    setPlannedAgents([]);
    setChat([{ role: 'user', text: firstText }]);
    setConnected(false);
    setStarted(false);
    setPlanActive(false);
    endStream();           // 清空 busy
    endAssistantStream();  // 清掉可能的空占位

    ws.onopen = () => {
      setConnected(true);
      const first = firstPendingRef.current || '';
      ws.send(JSON.stringify({ user_query: first }));
      message.success('已连接，开始流式分析…');
    };

    ws.onmessage = (ev) => {
      const msg: WsMsg = JSON.parse(ev.data);
      switch (msg.type) {
        /** ---------- 父流程：规划 ---------- */
        case 'plan_start':
          setStarted(true);
          setPlanActive(true);
          setPlanText('[规划] ');
          break;
        case 'plan_delta': {
          const delta = String(msg.data ?? '');
          setPlanText(prev => prev + delta);
          try {
            const obj = JSON.parse(delta);
            const arr = Array.isArray(obj?.agents) ? obj.agents.filter((x: any)=> typeof x === 'string') : [];
            if (arr.length) setPlannedAgents(arr);
          } catch {}
          break;
        }
        case 'plan_end':
          setPlanText(prev => prev + '\n[规划完成]\n');
          setPlanActive(false);
          break;

        /** ---------- 子 Agent 进度 ---------- */
        case 'agent_start': {
          setStarted(true);
          const { agent, args } = msg.data || {};
          if (!agent) break;
          setAgents(prev => ({
            ...prev,
            [agent]: {
              name: agent,
              stage: 'queued',
              percent: 0,
              timeline: [{ text: `开始：${JSON.stringify(args || {})}`, ts: Date.now() }],
              startedAt: Date.now(),
              narrationBuffer: ''
            }
          }));
          break;
        }
        case 'agent_delta': {
          const d = msg.data;
          if (!d || typeof d !== 'object' || !d.agent) break;
          const { agent, text, stage, percent } = d;
          setAgents(prev => {
            const a = prev[agent] || { name: agent, timeline: [] as any[] };
            // 你项目里有 accumulateNarration 工具，这里沿用
            const { sentences, buffer } = (window as any).accumulateNarration
              ? (window as any).accumulateNarration(a.narrationBuffer || '', String(text || ''))
              : { sentences: [String(text || '')], buffer: '' };
            const newLines = sentences.map((s: string) => ({ text: s.trim(), ts: Date.now() })).filter((s: any) => s.text);
            return {
              ...prev,
              [agent]: {
                ...a,
                stage: stage ?? a.stage,
                percent: typeof percent === 'number' ? percent : a.percent,
                narrationBuffer: buffer,
                timeline: [...newLines.reverse(), ...(a.timeline || [])].slice(0, 200),
              }
            };
          });
          break;
        }
        case 'agent_step': {
          const { agent, search_queries, sources, conclusion } = msg.data || {};
          if (!agent) break;
          setAgents(prev => {
            const a = prev[agent] || { name: agent, timeline: [] as any[] };
            return {
              ...prev,
              [agent]: {
                ...a,
                search_queries: Array.isArray(search_queries) ? search_queries : a.search_queries,
                sources: Array.isArray(sources) ? sources : a.sources,
                step_conclusion: typeof conclusion === 'string' ? conclusion : a.step_conclusion,
              }
            };
          });
          break;
        }
        case 'agent_end': {
          const { agent, ok, payload } = msg.data || {};
          if (!agent) break;
          setAgents(prev => {
            const a = prev[agent] || { name: agent, timeline: [] as any[] };
            return {
              ...prev,
              [agent]: {
                ...a,
                ok,
                payload,
                stage: ok ? 'completed' : 'error',
                percent: 100,
                endedAt: Date.now(),
                timeline: [{ text: ok ? '完成' : '失败', ts: Date.now() }, ...(a.timeline || [])],
              }
            };
          });
          break;
        }

        /** ---------- 最终报告流（写到对话框） ---------- */
        case 'final_start':
          beginAssistantStream('final');
          beginStream('final');
          break;
        case 'final_delta':
          appendAssistantDelta(String(msg.data ?? ''));
          break;
        case 'final_end':
          endAssistantStream();
          endStream('final');
          break;

        /** ---------- 持续对话流（追问） ---------- */
        case 'chat_start':
          beginAssistantStream('chat');
          beginStream('chat');
          break;
        case 'chat_delta':
          appendAssistantDelta(String(msg.data ?? ''));
          break;
        case 'chat_end':
          endAssistantStream();
          endStream('chat');
          break;

        /** ---------- 错误兜底 ---------- */
        case 'error':
          endAssistantStream();
          endStream();
          message.error(String(msg.data || '后端错误'));
          break;
      }
    };

    ws.onclose = () => { setConnected(false); endAssistantStream(); endStream(); };
    ws.onerror = () => { message.error('WebSocket 连接出错'); endAssistantStream(); endStream(); };
  };

  /** ---------------- 发送追问：禁发但可输入 ---------------- */
  const sendFollowup = () => {
    const text = followup.trim();
    if (!text) return;

    if (sendDisabled) {
      message.info('系统正在运行，稍后再发送问题～');
      return;
    }

    setFollowup('');

    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      ensureWsAndSend(text);
      // 首轮 busy 由 final_start 触发，不手动 beginStream
    } else {
      wsRef.current.send(JSON.stringify({ type: 'user_turn', text }));
      setChat(prev => [...prev, { role: 'user', text }]);
      beginStream('chat'); // 追问发出立即置忙，防止网络慢时提前解锁
    }
  };

  /** ---------------- 总体进度（供顶部悬浮条用） ---------------- */
  const overall = useMemo(() => {
    const expected = new Set<string>([...plannedAgents, ...Object.keys(agents)]);
    ['resolver','rating','team','review'].forEach(a => expected.add(a));
    const names = Array.from(expected);
    if (!names.length) return { percent: 0, completed: 0, total: 0, running: [] as string[] };
    let sum = 0, completed = 0; const running: string[] = [];
    for (const n of names) {
      const p = agents[n]?.percent ?? 0;
      sum += (typeof p === 'number' ? p : 0);
      if ((agents[n]?.stage === 'completed') || p >= 100) completed += 1;
      else if (p > 0) running.push(n);
    }
    const percent = Math.max(0, Math.min(100, Math.round(sum / names.length)));
    return { percent, completed, total: names.length, running };
  }, [plannedAgents, agents]);

  /** ---------------- 只禁发不禁输：统一判断 ---------------- */
  const agentRunning = useMemo(() => {
    return Object.values(agents).some(a => a?.stage && a.stage !== 'completed' && a.stage !== 'error');
  }, [agents]);
  const sendDisabled = busy || planActive || agentRunning;

  return (
    <div className="wrap">
      {/* 顶部悬浮总进度条 + 顶部抽屉 */}
      <TopAgentProgress started={started} overall={overall} agents={agents} />

      <Card className="panel">
        <Title level={3}>影视好看度评估（全量 WS 流式 | Gemini 多Agent）</Title>
        <Paragraph type="secondary">直接在下方对话框提问即可开始；最终报告与追问都在同一对话流中呈现。</Paragraph>
      </Card>

      {/* 对话区（最终报告流 + 追问流） */}
      <Card size="small" title="对话（最终报告与追问均在此显示）" style={{ marginTop: 12 }}>
        <List
          size="small"
          dataSource={chat}
          renderItem={(m, i) => (
            <List.Item style={{ padding: 6 }}>
              <div style={{ width: '100%' }}>
                <Tag color={m.role==='user' ? 'gold' : 'geekblue'}>{m.role}</Tag>
                <div className="md-content" style={{ marginTop: 4 }}>
                  {m.role === 'assistant'
                    ? <ReactMarkdown remarkPlugins={[remarkGfm]}>{m.text}</ReactMarkdown>
                    : <Text>{m.text}</Text>}
                </div>
              </div>
            </List.Item>
          )}
        />

        {/* 悬浮输入栏（固定在底部） */}
        <div className="floating-composer">
          <Space.Compact style={{ width: '100%' }}>
            <Input.TextArea
              value={followup}
              onChange={(e)=>setFollowup(e.target.value)}
              autoSize={{ minRows: 1, maxRows: 4 }}
              placeholder={sendDisabled ? '系统正在运行，先写写你的想法也行～' : '请输入你的问题（Shift+Enter 换行）'}
              // 允许输入，不禁用
              onPressEnter={(e)=>{ 
                if(!e.shiftKey){
                  e.preventDefault(); 
                  if (!sendDisabled) sendFollowup();
                }
              }}
            />
            <Button
              type="primary"
              onClick={sendFollowup}
              loading={busy}            // loading 只跟口述阶段关联
              disabled={sendDisabled}   // 禁止发送（父/子/口述任一在跑）
              icon={<SendOutlined />}
            >
              {busy ? '生成中…' : '发送'}
            </Button>
          </Space.Compact>
        </div>
        {/* 为避免被悬浮输入栏遮挡，底部加留白 */}
        <div className="page-bottom-pad" />
      </Card>
    </div>
  );
}
