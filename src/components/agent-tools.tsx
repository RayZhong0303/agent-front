import React from 'react';
import { Badge, Button, Card, Divider, Flex, List, Popover, Progress, Space, Table, Tag, Typography } from 'antd';
import { CodeOutlined, LinkOutlined } from '@ant-design/icons';

const { Text, Paragraph } = Typography;

export function SearchChips({ queries = [] as string[] }) {
  if (!queries.length) return <Text type="secondary">无</Text>;
  return (
    <div>
      {queries.map((q, i) => (
        <Tag key={i} style={{ marginBottom: 6 }}>{q}</Tag>
      ))}
    </div>
  );
}

export function SourcesTable({
  sources = [] as { site: string; url: string; note?: string }[],
}) {
  const cols = [
    { title: '站点', dataIndex: 'site', key: 'site', width: 160, render: (v: string) => <Tag>{v}</Tag> },
    { title: '说明', dataIndex: 'note', key: 'note', render: (v: string) => v || '-' },
    { title: '链接', dataIndex: 'url', key: 'url', width: 100, render: (u: string) => u ? <a href={u} target="_blank" rel="noreferrer"><LinkOutlined /> 源</a> : '-' },
  ];
  return (
    <Table
      rowKey={(r) => r.url + r.site}
      size="small"
      columns={cols as any}
      dataSource={sources}
      pagination={false}
    />
  );
}

export function RatingsTable({
  sites = [] as { site: string; rating: number; raw?: string; votes?: number; url?: string }[],
}) {
  const cols = [
    { title: '平台', dataIndex: 'site', key: 'site', width: 140, render: (v: string) => <Tag>{v}</Tag> },
    { title: '评分(0-10)', dataIndex: 'rating', key: 'rating', width: 130, render: (r: number) => <Badge color={r>=8?'green':r>=6?'blue':'volcano'} text={<b>{(typeof r==='number'?r.toFixed(1):r)}</b>} /> },
    { title: '票数', dataIndex: 'votes', key: 'votes', width: 100, render: (v: number) => (typeof v==='number'? v.toLocaleString() : '-') },
    { title: '原始/链接', dataIndex: 'url', key: 'url', render: (_: any, rec: any) => (
      <Space>
        {rec.raw ? <Popover title="原始值" content={<div style={{ maxWidth: 300, whiteSpace: 'pre-wrap' }}>{rec.raw}</div>}><Tag>raw</Tag></Popover> : null}
        {rec.url ? <a href={rec.url} target="_blank" rel="noreferrer"><LinkOutlined /> 源</a> : null}
      </Space>
    )},
  ];
  return <Table rowKey={(r) => (r.site + (r.url||''))} size="small" columns={cols as any} dataSource={sites} pagination={false} />;
}

export function SentimentBar({ pos = 0, neg = 0, title = '总体倾向' }) {
  const p = Math.max(0, Math.min(100, Math.round((typeof pos==='number'?pos* (pos<=1?100:1):0))));
  const n = Math.max(0, Math.min(100, Math.round((typeof neg==='number'?neg* (neg<=1?100:1):0))));
  return (
    <Card size="small" title={title}>
      <Flex gap={12} align="center">
        <Text>正面</Text>
        <Progress percent={p} status="active" style={{ flex: 1 }} />
        <Text>负面</Text>
        <Progress percent={n} status="exception" style={{ flex: 1 }} />
      </Flex>
    </Card>
  );
}

export function Timeline({ items = [] as string[] }) {
  if (!items.length) return <Text type="secondary">暂无过程</Text>;
  return (
    <List
      size="small"
      dataSource={items}
      renderItem={(t, i) => <List.Item style={{ padding: '4px 0' }}><Text>{t}</Text></List.Item>}
    />
  );
}

export function JsonButton({ data }: { data: any }) {
  if (!data) return null;
  const json = JSON.stringify(data, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  return (
    <Button size="small" icon={<CodeOutlined />} href={url} download="payload.json" target="_blank">
      下载原始JSON
    </Button>
  );
}

export function StepConclusion({ text }: { text?: string }) {
  if (!text) return null;
  return (
    <Card size="small" bordered={false} style={{ background: 'rgba(0,0,0,0.02)' }}>
      <Paragraph style={{ marginBottom: 0 }}>
        <Text strong>本步结论：</Text>
        {text}
      </Paragraph>
    </Card>
  );
}
