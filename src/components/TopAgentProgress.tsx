import React, { useState } from 'react';
import { Drawer, Progress, Space, Tag, Typography, Tooltip } from 'antd';
import { CaretDownOutlined } from '@ant-design/icons';
import AgentBoard from './agent-board';

const { Text } = Typography;

export type OverallState = {
  percent: number;
  completed: number;
  total: number;
  running: string[];
};

export default function TopAgentProgress({
  started,
  overall,
  agents,
}: {
  started: boolean;
  overall: OverallState;
  agents: Record<string, any>;
}) {
  const [open, setOpen] = useState(false);

  if (!started) return null;

  const status = overall.percent >= 100 ? 'success' : 'active';

  return (
    <>
      {/* 顶部悬浮进度条 */}
      <div className="top-progress-bar" onClick={() => setOpen(true)}>
        <Space size={10} align="center">
          <Tag
            color={overall.percent >= 100 ? 'green' : 'blue'}
            style={{ marginRight: 6 }}
          >
            {overall.completed}/{overall.total} 完成
          </Tag>
          <div style={{ width: 260 }}>
           <Progress
    percent={overall.percent}
    size="small"
    status={status as any}
    strokeWidth={10}  // 稍微粗一点，显眼
    strokeColor={overall.percent >= 100 ? '#52c41a' : '#1677ff'}
  />
          </div>
          {overall.running.length > 0 && (
            <Tooltip title={`运行中：${overall.running.join('、')}`}>
              <Text type="secondary" ellipsis style={{ maxWidth: 220 }}>
                运行中：{overall.running.join('、')}
              </Text>
            </Tooltip>
          )}
          <CaretDownOutlined style={{ color: 'rgba(0,0,0,.45)' }} />
        </Space>
      </div>

      {/* 顶部下拉抽屉（带自定义宽度、居中） */}
      <Drawer
        title="子Agent 实时进度"
        placement="top"
        height="80vh"
        closable
        maskClosable
        onClose={() => setOpen(false)}
        open={open}
        destroyOnClose
        maskStyle={{
          backgroundColor: 'rgba(0,0,0,0.35)',
          backdropFilter: 'blur(3px)',
        }}
        styles={{
          body: {
            paddingTop: 8,
            background: '#fafafa',
            overflow: 'auto',
            display: 'flex',
            justifyContent: 'center',
          },
          content: {
            width: '80%',               // 👈 固定宽度，可改为 '70%', '1000px' 等
            maxWidth: 1200,             // 👈 限制最大宽度
            margin: '0 auto',
            borderRadius: 12,
            boxShadow: '0 4px 20px rgba(0,0,0,0.12)',
            overflow: 'hidden',
          },
        }}
      >
        <div style={{ width: '100%' }}>
          <AgentBoard agents={agents as any} started={started} />
        </div>
      </Drawer>
    </>
  );
}
