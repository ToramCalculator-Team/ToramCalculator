# GameInputController

## 模块职责

`GameInputController` 接收 UI 或业务层产生的输入，按逻辑时刻写入输入缓冲。

1. 创建输入缓冲并持有写入端；缓冲在实例创建时交给宿主。
2. 接收用户操作和游戏指令，标注逻辑时刻后追加到缓冲。
3. 随交互式模拟创建和销毁。

## 理想结构

```typescript
class GameInputController {
  /**
   * 创建输入控制器与输入缓冲。
   *
   * @param design 输入布局与写入配置
   */
  constructor(design: GameInputDesign);

  /** 输入缓冲，创建时交给宿主。 */
  readonly buffer: SharedArrayBuffer;

  /**
   * 接收一项用户输入，标注逻辑时刻后写入输入缓冲。
   *
   * @param input 用户操作或游戏指令
   * @param timeMs 指令生效的逻辑时刻，由输入侧标注
   */
  receive(input: unknown, timeMs: number): void;

  /** 释放输入缓冲。 */
  dispose(): void;
}
```

## 关键设计决策

### 1. 指令序列只追加

缓冲保存带逻辑时刻的指令序列，写入只追加。读取方各自维护读取位置，读取不消费数据，因此同一条指令序列可以同时供多个游戏系统使用。

### 2. 输入控制器唯一

交互式模拟在服务内唯一，输入控制器因此也唯一。全部游戏系统共用这一条输入，这是"相同操作"的实现方式。

### 3. 实时输入与脚本输入使用同一布局

用户操作写入的指令与方案中的输入指令队列形状一致。实时操作可以直接录制为流程对比使用的指令队列。
