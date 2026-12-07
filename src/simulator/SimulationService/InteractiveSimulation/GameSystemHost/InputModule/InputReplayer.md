# InputReplayer（回放器）

## 模块职责

回放器主要负责在实时驱动下回放方案的输入指令队列，是一种[输入模块](./GameInputModule.md)。

1. 每次读取给出时刻不晚于截止时刻的后续指令。
2. 让每条指令保持自己的时刻。

## 理想结构

```typescript
class InputReplayer implements GameInputModule {
  /**
   * @param commands 方案的输入指令队列，按逻辑时刻排列
   */
  constructor(commands: readonly TimedCommand[]);

  read(untilMs: number): readonly TimedCommand[];
}
```

## 关键设计决策

### 1. 指令在自己的时刻生效

**设计理念**：回放的轨迹与推进周期无关。

指令带着自己的时刻交给游戏系统，游戏系统把它排到那个逻辑时刻。推进周期只决定指令何时被交付，暂停与倍速对回放同样生效。

### 2. 录制与手写的指令队列走同一条路径

**设计理念**：方案只有一种形态。

录制得到的时刻落在推进时刻上，手写的时刻可以是任意整数毫秒，两者都在各自的时刻生效。指令队列的合法性由游戏系统在接收时校验。
