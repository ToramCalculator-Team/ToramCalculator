# BatchSimulation

## 模块职责

批量模拟任务在 worker 池的一个 worker 中运行一个方案到终止条件，并返回运行记录。一个任务对应一次批量实验。

1. 按方案的游戏实现标识加载游戏实现，按初始状态构造游戏系统。
2. 按记录声明创建记录器，按终止条件创建终止观察者；两者订阅工作边界通知。
3. 连续推进游戏系统：每项逻辑工作结束后立即安排下一项，不等待真实时间。
4. 终止条件成立时停止推进，把记录器的结果封闭为运行记录。
5. 任务的失败与超时由 worker 池的重试与回收机制处理。

## 理想结构

```typescript
/** 一次批量运行。 */
interface BatchSimulationTask {
  /** 待验证的方案。 */
  scheme: Scheme;
  /** 终止条件。 */
  termination: TerminationConditions;
  /** 参与记录的字段。 */
  recording: readonly FieldSelection[];
}

/** 终止条件。 */
interface TerminationConditions {
  /** 逻辑时间上限，单位毫秒；保证每次运行都会结束。 */
  readonly maxTimeMs: number;
  /** 目标全部死亡时终止。 */
  readonly stopWhenAllTargetsDefeated?: boolean;
  /** 指令队列执行完毕时终止。 */
  readonly stopWhenCommandsExhausted?: boolean;
}

/** 运行记录。 */
interface ExperimentRecord {
  /** 每个字段一条变化点序列。 */
  series: readonly FieldSeries[];
  /** 终止原因与终止时的逻辑时刻。 */
  termination: {
    reason: TerminationReason;
    timeMs: number;
  };
}
```

## 关键设计决策

### 1. 连续推进

批量模拟以 `Continuous` 方式构造游戏系统，不接时钟：游戏系统完成一项逻辑工作后，推进循环立即安排下一项。心跳驱动的系统连续执行 tick，事件驱动的系统连续处理事件，两者都以"推进到下一项逻辑工作"的形态运行。

### 2. 终止条件是数据

终止条件以可跨线程传输的数据描述，可以组合。逻辑时间上限必须给出，保证任何运行都会结束；其余条件可选。

### 3. 终止观察者在工作边界判断

终止观察者订阅工作边界通知，每次通知时读取状态视图，条件成立时停止推进并给出终止原因。判定依据与记录器读取的是同一个状态视图，两者使用的时刻一致。

### 4. 记录器只读状态视图

记录器按记录声明采集字段，只读状态视图，不改变状态。记录器保留每个变化点，不丢弃中间值。记录与终止判定都不影响推进结果。

### 5. 一个任务一个实验

任务之间互不依赖，由 worker 池按可用 worker 分配。提交顺序与完成顺序不保证一致。
