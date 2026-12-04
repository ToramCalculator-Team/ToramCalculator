# TerminationObserver（终止观察者）

## 模块职责

终止观察者只用于批量模拟：按终止条件判断一次运行是否结束。交互式模拟的结束由生命周期控制器决定。

1. 接收终止条件，订阅事件条件中的事件。
2. 订阅工作边界通知，每次通知时读取统一状态对象并判断。
3. 条件成立时上报终止原因与终止时的逻辑时刻。

## 理想结构

```typescript
/** 一项终止条件。 */
type TerminationCondition =
  /** 事件发生时终止；选择的写法是所有权路径加事件名。 */
  | { kind: "event"; selection: string }
  /** 字段的值与阈值的比较成立时终止；字段是统一状态对象的字段路径。 */
  | { kind: "threshold"; field: string; comparison: "<" | "<=" | ">" | ">=" | "=="; value: number };

/** 终止条件。 */
interface TerminationConditions {
  /** 逻辑时间上限，单位毫秒。 */
  maxTimeMs: number;
  /** 任意一项成立即终止。 */
  conditions?: readonly TerminationCondition[];
}

/** 终止判断结果。 */
interface TerminationResult {
  /** 终止原因：条件成立、到达时间上限或游戏系统没有后续工作。 */
  reason: "condition" | "maxTime" | "workExhausted";
  /** 成立的条件；原因是 `condition` 时给出。 */
  condition?: TerminationCondition;
  /** 终止时的逻辑时刻，单位毫秒。 */
  timeMs: number;
}

class TerminationObserver {
  /**
   * @param gameSystem 被判断的游戏系统
   * @param conditions 终止条件
   * @throws 条件引用的字段或事件所在的反应器不存在时抛出错误
   */
  constructor(gameSystem: GameSystem, conditions: TerminationConditions);

  /** 按当前状态判断一次；任务在 `initialize` 之后调用一次，此后的判断由工作边界通知驱动。 */
  check(): void;

  /**
   * 登记终止通知。
   *
   * @param listener 条件成立时调用
   * @returns 取消登记的函数
   */
  onTerminate(listener: (result: TerminationResult) => void): () => void;

  /** 取消订阅并释放。 */
  dispose(): void;
}
```

## 关键设计决策

### 1. 判定与记录读同一个状态视图

终止观察者与记录器订阅同一条工作边界通知，读到的状态与时刻一致。记录里的最后一个变化点就是终止时刻的状态。

### 2. 终止条件是数据

终止条件以可跨线程传输的纯数据描述。条件有两种：事件与阈值，任意一项成立即终止。阵营成员全部死亡这类条件写成阈值：游戏系统把阵营的存活人数登记为字段，条件是该字段 `<= 0`。

### 3. 终止在工作边界上报

事件在逻辑工作进行中发生，终止观察者记下它，在这项工作的边界上报。终止时刻的状态因此是结算完成的状态，与记录器读到的一致。

### 4. 任何运行都会结束

逻辑时间上限必须给出，到达或越过上限的第一个工作边界即终止。游戏系统没有后续工作时不会再有工作边界，这时以 `workExhausted` 终止。同一边界上多个原因成立时，取条件，其次时间上限。终止只上报一次。

### 5. 条件成立是正常结束

终止观察者上报结果，由任务释放游戏系统并封闭记录。它不抛出、不丢弃已经采集的数据、不改变终止时刻的状态。

### 6. 只读

判断只读取状态与事件，不推进、不写入。同一方案带终止观察者与不带终止观察者两次运行，推进到终止时刻的状态一致。
