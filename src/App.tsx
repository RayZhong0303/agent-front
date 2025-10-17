import React, { useMemo, useRef, useState } from 'react';
import { Button, Card, Col, Collapse, Divider, Flex, Input, Progress, Row, Space, Statistic, Tag, Typography, message } from 'antd';
import { PlayCircleOutlined } from '@ant-design/icons';
import './app.css';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { SearchChips, SourcesTable, RatingsTable, SentimentBar, Timeline as AgentTimeline, JsonButton, StepConclusion } from './components/agent-tools';
import { accumulateNarration } from './utils/narration';

const { Title, Paragraph, Text } = Typography;

type EventType =
  | 'plan_start' | 'plan_delta' | 'plan_end'
  | 'agent_start' | 'agent_delta' | 'agent_step' | 'agent_end'
  | 'final_start' | 'final_delta' | 'final_end'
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

function normalizeList(input: any): string[] {
  if (!input) return [];
  if (Array.isArray(input)) {
    return input.map((x:any)=>{
      if (typeof x === 'string') return x;
      if (x && typeof x === 'object') return x.name || x.title || x.person || x.value || JSON.stringify(x);
      return String(x);
    }).filter(Boolean);
  }
  if (typeof input === 'string') return input.split(/[、,，\n]/).map(s => s.trim()).filter(Boolean);
  if (typeof input === 'object') return Object.values(input).flatMap(normalizeList);
  return [];
}

export default function App() {
  const [query, setQuery] = useState('诺兰那部原子弹电影好看吗？');
  const [connected, setConnected] = useState(false);

  const [planText, setPlanText] = useState('');
  const [plannedAgents, setPlannedAgents] = useState<string[]>([]); // ← 总体进度所需

  const [finalText, setFinalText] = useState('');
  const [agents, setAgents] = useState<Record<string, AgentState>>({});
  const wsRef = useRef<WebSocket | null>(null);

  const connect = () => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) return;
    const ws = new WebSocket('ws://localhost:8000/ws');
    wsRef.current = ws;

    setPlanText(''); setFinalText(''); setAgents({});
    setPlannedAgents([]);
    setConnected(false);

    ws.onopen = () => {
      setConnected(true);
      ws.send(JSON.stringify({ user_query: query }));
      message.success('WebSocket 已连接，开始流式分析…');
    };

    ws.onmessage = (ev) => {
      const msg: WsMsg = JSON.parse(ev.data);
      switch (msg.type) {
        case 'plan_start':
          setPlanText('[规划] ');
          break;

        case 'plan_delta': {
          const delta = String(msg.data ?? '');
          setPlanText(prev => prev + delta);
          // 尝试解析出 agents 列表，记录 plannedAgents 以便计算总进度
          try {
            const obj = JSON.parse(delta);
            const arr = Array.isArray(obj?.agents) ? obj.agents.filter((x: any)=> typeof x === 'string') : [];
            if (arr.length) setPlannedAgents(arr);
          } catch {}
          break;
        }

        case 'plan_end':
          setPlanText(prev => prev + '\n[规划完成]\n');
          break;

        case 'agent_start': {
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
              narrationBuffer: '',
            }
          }));
          break;
        }

        case 'agent_delta': {
          const d = msg.data;
          if (!d || typeof d !== 'object' || !d.agent) break; // 防御
          const { agent, text, stage, percent } = d;
          setAgents(prev => {
            const a = prev[agent] || { name: agent, timeline: [] as any[] };
            const { sentences, buffer } = accumulateNarration(a.narrationBuffer || '', String(text || ''));
            const newLines = sentences.map(s => ({ text: s.trim(), ts: Date.now() })).filter(s => s.text);
            return {
              ...prev,
              [agent]: {
                ...a,
                stage: stage ?? a.stage,
                percent: typeof percent === 'number' ? percent : a.percent,
                narrationBuffer: buffer,
                timeline: [...newLines.reverse(), ...(a.timeline || [])].slice(0, 200),
              }
            }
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
            }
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
            }
          });
          break;
        }

        case 'final_start':
          setFinalText('[报告]\n');
          break;

        case 'final_delta':
          setFinalText(prev => prev + (msg.data || ''));
          break;

        case 'final_end':
          setFinalText(prev => prev + '\n[结束]\n');
          wsRef.current?.close();
          break;

        case 'error':
          message.error(String(msg.data || '后端错误'));
          break;
      }
    };

    ws.onclose = () => setConnected(false);
    ws.onerror = () => message.error('WebSocket 连接出错');
  };

  // ---- 总体进度计算 ----
  const overall = useMemo(() => {
    // 期望执行的 agent 集合 = 规划 + 实际出现（有些模型会少报，取并集更稳）
    const expected = new Set<string>([...plannedAgents, ...Object.keys(agents)]);
    // 默认把 resolver/rating/team/review 都纳入（以防模型没报全）
    ['resolver', 'rating', 'team', 'review'].forEach(a => expected.add(a));

    const names = Array.from(expected);
    if (!names.length) return { percent: 0, completed: 0, total: 0, running: [] as string[] };

    let sum = 0;
    let completed = 0;
    const running: string[] = [];
    for (const n of names) {
      const p = agents[n]?.percent ?? 0; // 未启动按 0%
      sum += (typeof p === 'number' ? p : 0);
      if ((agents[n]?.stage === 'completed') || p >= 100) completed += 1;
      else if (p > 0) running.push(n);
    }
    const percent = Math.max(0, Math.min(100, Math.round(sum / names.length)));
    return { percent, completed, total: names.length, running };
  }, [plannedAgents, agents]);

  const agentPanels = useMemo(() => {
    const keys = Object.keys(agents);
    if (!keys.length) return <Text type="secondary">等待子Agent启动…</Text>;
    return (
      <Collapse accordion>
        {keys.map(k => {
          const a = agents[k];
          const elapsed = a.startedAt ? ((a.endedAt || Date.now()) - a.startedAt) / 1000 : 0;
          return (
            <Collapse.Panel
              header={
                <Flex justify="space-between" align="center" style={{ width: '100%' }}>
                  <Space>
                    <Tag color={a.stage==='completed'?'green': a.stage==='error'?'red':'blue'}>{a.stage || 'running'}</Tag>
                    <Text strong>{a.name}</Text>
                  </Space>
                  <Space>
                    <Progress percent={a.percent ?? 0} size="small" style={{ width: 160 }} status={a.stage==='error'?'exception': a.stage==='completed'?'success':'active'} />
                    <Text type="secondary">{elapsed.toFixed(1)}s</Text>
                  </Space>
                </Flex>
              }
              key={k}
            >
              <Card size="small" title="执行细节">
                <Space direction="vertical" style={{ width: '100%' }}>
                  <div>
                    <Text strong>搜索关键词：</Text>
                    <SearchChips queries={a.search_queries || []} />
                  </div>
                  {!!a.sources?.length && (
                    <>
                      <Divider style={{ margin: '8px 0' }} />
                      <Text strong>参考站点：</Text>
                      <SourcesTable sources={a.sources as any} />
                    </>
                  )}
                  <StepConclusion text={a.step_conclusion} />
                </Space>
              </Card>

              <Card size="small" title="过程时间线" style={{ marginTop: 8 }}>
                <AgentTimeline items={(a.timeline || []).map(x => x.text)} />
              </Card>

              {a.payload && a.name === 'run_rating' && (
                <Card size="small" title="评分汇总" style={{ marginTop: 8 }}>
                  <RatingsTable sites={a.payload?.sites || []} />
                  <div style={{ marginTop: 8 }}><JsonButton data={a.payload} /></div>
                </Card>
              )}

              {a.payload && a.name === 'run_review' && (
                <Card size="small" title="舆情与评论" style={{ marginTop: 8 }}>
                  <SentimentBar
                    pos={(a.payload?.sources_detail?.[0]?.pos_ratio ?? 0)}
                    neg={(a.payload?.sources_detail?.[0]?.neg_ratio ?? 0)}
                    title="情绪占比(示意)"
                  />
                  <div style={{ marginTop: 8 }}><JsonButton data={a.payload} /></div>
                </Card>
              )}

              {a.payload && a.name === 'run_team' && (
                <Card size="small" title="阵容原始数据" style={{ marginTop: 8 }}>
                  <Paragraph>
                    <Text strong>导演：</Text>{normalizeList(a.payload?.team?.director).join('、') || '—'}
                  </Paragraph>
                  <Paragraph>
                    <Text strong>主演：</Text>{normalizeList(a.payload?.team?.cast).join('、') || '—'}
                  </Paragraph>
                  <div style={{ marginTop: 8 }}><JsonButton data={a.payload} /></div>
                </Card>
              )}
            </Collapse.Panel>
          )
        })}
      </Collapse>
    );
  }, [agents]);

  return (
    <div className="wrap">
      <Card className="panel">
        <Title level={3}>影视好看度评估（全量 WS 流式 | Gemini 多Agent）</Title>
        <Paragraph type="secondary">每个子Agent会实时输出：过程日志、搜索关键词、参考站点与本步结论；最终报告流式生成。</Paragraph>
        <Space.Compact style={{ width: '100%', marginBottom: 12 }}>
          <Input.TextArea value={query} onChange={(e)=>setQuery(e.target.value)} autoSize={{minRows:2,maxRows:4}} placeholder="例如：诺兰那部讲原子弹的电影好不好看？" />
        </Space.Compact>
        <Button type="primary" icon={<PlayCircleOutlined />} onClick={connect} disabled={connected}>开始评估</Button>
      </Card>

      {/* 总体进度条 */}
      <Card size="small" style={{ marginBottom: 12 }}>
        <Flex align="center" justify="space-between">
          <Space>
            <Text strong>总体进度</Text>
            <Tag color={overall.percent>=100?'green':'blue'}>
              {overall.completed}/{overall.total} 完成
            </Tag>
            {overall.running.length>0 && (
              <Text type="secondary">运行中：{overall.running.join('、')}</Text>
            )}
          </Space>
          <div style={{ width: 360 }}>
            <Progress percent={overall.percent} status={overall.percent>=100?'success':'active'} />
          </div>
        </Flex>
      </Card>

      <Row gutter={12}>
        <Col span={12}>
          <Card size="small" title="任务规划（流式）">
            <pre className="md-view">{planText || '等待中…'}</pre>
          </Card>
        </Col>
        <Col span={12}>
          <Card size="small" title="最终报告（流式）">
  <div className="md-content">
    <ReactMarkdown remarkPlugins={[remarkGfm]}>
      {finalText || '等待中…'}
    </ReactMarkdown>
  </div>
</Card>

        </Col>
      </Row>

      <Card size="small" title="子Agent 全流程" style={{ marginTop: 12 }}>
        {agentPanels}
      </Card>
    </div>
  );
}
