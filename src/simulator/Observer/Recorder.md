# Recorder

## 模块职责

记录器只用于批量模拟：在一次运行过程中收集选定字段的变化，运行结束时封闭为运行记录。

1. 接收记录声明中的字段列表。
2. 订阅游戏系统的工作边界通知，每次通知时读取这些字段并记录变化点。
3. 运行结束时返回每个字段的变化点序列。

## 理想结构

```typescript
/** 一个变化点。 */
interface ChangePoint {
  /** 变化发生的逻辑时刻，单位毫秒。 */
  timeMs: number;
  value: number;
}

/** 一个字段的记录。 */
interface FieldSeries {
  field: string;
  /** 按逻辑时刻递增的变化点序列。 */
  points: readonly ChangePoint[];
}

interface Recorder {
  /** 游戏系统完成一项逻辑工作时调用。 */
  sample(): void;

  /**
   * 封闭记录并返回。
   *
   * @returns 每个字段一条变化点序列
   */
  close(): readonly FieldSeries[];
}
```

## 关键设计决策

### 1. 采样由工作边界通知驱动

记录器订阅工作边界通知，每项逻辑工作完成后采样一次。不存在固定周期，采样点与逻辑工作一一对应。

### 2. 读取只读状态视图

记录器只读取状态视图。通知发生在状态结算之后，读取不改变状态；接入与否不影响模拟结果。

## 使用方式

```typescript
// 运行结束时，按字段把多个方案的记录横向合并，即为对比结果。
const columns = records.map((record) => record.series);
```
