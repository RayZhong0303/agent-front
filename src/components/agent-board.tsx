import React, { useEffect, useMemo, useState } from 'react';
import { Badge, Card, Divider, Empty, Flex, Progress, Segmented, Skeleton, Space, Tag, Typography } from 'antd';
import { RatingsTable, SearchChips, SourcesTable, StepConclusion, SentimentBar, JsonButton } from './agent-tools';

const { Text, Paragraph } = Typography;

type Source = { site: string; url: string; note?: string };
type SiteRating = { site: string; rating?: number; raw?: string; votes?: number; url?: string };

export type AgentState = {
  name: string;
  stage?: string;
  percent?: number;
  timeline: { text: string; ts: number }[];
  payload?: any;
  search_queries?: string[];
  sources?: Source[];
  step_conclusion?: string;
  startedAt?: number;
  endedAt?: number;
  ok?: boolean;
};

export default function AgentBoard({
  agents,
  started,                   // <—— 新增：是否已经开始（由父组件传入）
}: {
  agents: Record<string, AgentState>,
  started: boolean,
}) {
  const ordered = useMemo(() => {
    const names = Object.keys(agents);
    const order = ['resolver', 'rating', 'team', 'review'];
    names.sort((a,b) => order.indexOf(a) - order.indexOf(b));
    return names;
  }, [agents]);

  const [active, setActive] = useState<string | null>(null);

  // 当出现首个 agent 时，自动选中第一个
  useEffect(() => {
    if (!active && ordered.length) setActive(ordered[0]);
    // 如果当前 active 不在列表里（比如刷新了 state），回退到第一个
    if (active && !ordered.includes(active) && ordered.length) setActive(ordered[0]);
  }, [ordered, active]);

  // 未开始时：显示简洁的空状态，而不是骨架屏
  if (!started || ordered.length === 0) {
    return (
      <Card size="small" title="子Agent 全流程（切换查看）">
        <Empty description="发送首条问题后，这里会显示各个子Agent的实时进度与结果" />
      </Card>
    );
  }

  const currentKey = active || ordered[0];
  const a = agents[currentKey];

  const header = (
    <Flex align="center" justify="space-between" style={{ marginBottom: 8 }}>
      <Segmented
        value={currentKey}
        onChange={(v) => setActive(String(v))}
        options={[
          { label: '解析（resolver）', value: 'resolver' },
          { label: '评分（rating）', value: 'rating' },
          { label: '阵容（team）', value: 'team' },
          { label: '评论（review）', value: 'review' },
        ]}
      />
      <Space>
        {a?.stage && <Tag color={a.stage==='completed'?'green': a.stage==='error'?'red':'blue'}>{a.stage}</Tag>}
        <div style={{ width: 200 }}>
          <Progress percent={a?.percent ?? 0} size="small" status={a?.stage==='error'?'exception': a?.stage==='completed'?'success':'active'} />
        </div>
      </Space>
    </Flex>
  );

  // 有了 started，但某个 agent 还没启动：这时再用骨架屏占位（合理）
  if (!a) {
    return (
      <Card size="small" title="子Agent 全流程（切换查看）">
        {header}
        <Skeleton active paragraph={{ rows: 3 }} />
        <Divider />
        <Skeleton active paragraph={{ rows: 6 }} />
      </Card>
    );
  }

  const elapsed = a.startedAt ? ((a.endedAt || Date.now()) - a.startedAt) / 1000 : 0;

  // 规范化评分数据，避免类型报错（可保留你之前的方案A）
  const normalizedSites = ((a.payload?.sites || []) as any[]).map(s => ({
    site: String(s?.site ?? ''),
    rating: typeof s?.rating === 'number' ? s.rating : Number.NaN,
    raw: s?.raw,
    votes: typeof s?.votes === 'number' ? s.votes : undefined,
    url: s?.url,
  }));

  return (
    <Card size="small" title="子Agent 全流程（切换查看）">
      {header}

      <Card size="small" bordered={false} style={{ background: 'rgba(0,0,0,0.03)' }}>
        <Space>
          <Badge status={a.stage==='completed' ? 'success' : a.stage==='error' ? 'error' : 'processing'} />
          <Text type="secondary">耗时：{elapsed.toFixed(1)}s</Text>
        </Space>
      </Card>

      <Divider style={{ margin: '12px 0' }} />

      <Flex gap={12} wrap="wrap">
        <Card size="small" title="步骤结论" style={{ flex: 1, minWidth: 260 }}>
          {a.step_conclusion
            ? <StepConclusion text={a.step_conclusion} />
            : <Skeleton active title={false} paragraph={{ rows: 2 }} />}
        </Card>

        <Card size="small" title="搜索关键词" style={{ flex: 1, minWidth: 260 }}>
          {a.search_queries?.length
            ? <SearchChips queries={a.search_queries} />
            : <Skeleton active title={false} paragraph={{ rows: 2 }} />}
        </Card>
      </Flex>

      <Divider style={{ margin: '12px 0' }} />

      <Card size="small" title="参考站点">
        {a.sources?.length
          ? <SourcesTable sources={a.sources as any} />
          : <Skeleton active title={false} paragraph={{ rows: 6 }} />}
      </Card>

      {a.name === 'rating' && a.payload && (
        <>
          <Divider style={{ margin: '12px 0' }} />
          <Card size="small" title="评分汇总">
            <RatingsTable sites={normalizedSites} />
            <div style={{ marginTop: 8 }}><JsonButton data={a.payload} /></div>
          </Card>
        </>
      )}

      {a.name === 'review' && a.payload && (
        <>
          <Divider style={{ margin: '12px 0' }} />
          <Card size="small" title="情绪概览">
            <SentimentBar
              pos={(a.payload?.sources_detail?.[0]?.pos_ratio ?? 0)}
              neg={(a.payload?.sources_detail?.[0]?.neg_ratio ?? 0)}
            />
            <div style={{ marginTop: 8 }}><JsonButton data={a.payload} /></div>
          </Card>
        </>
      )}

      {a.name === 'team' && a.payload && (
        <>
          <Divider style={{ margin: '12px 0' }} />
          <Card size="small" title="阵容摘要">
            <Paragraph>
              <Text strong>导演：</Text>{(a.payload?.team?.director || []).join?.('、') || '—'}
            </Paragraph>
            <Paragraph>
              <Text strong>主演：</Text>{(a.payload?.team?.cast || []).join?.('、') || '—'}
            </Paragraph>
            <div style={{ marginTop: 8 }}><JsonButton data={a.payload} /></div>
          </Card>
        </>
      )}

      <Divider style={{ margin: '12px 0' }} />
      <Card size="small" title="实时日志（自然语言）">
        {a.timeline?.length
          ? a.timeline.map((t, i) => (
              <div key={t.ts + '-' + i} className="review-row">
                <Text>{t.text}</Text>
              </div>
            ))
          : <Skeleton active title={false} paragraph={{ rows: 6 }} />}
      </Card>
    </Card>
  );
}
