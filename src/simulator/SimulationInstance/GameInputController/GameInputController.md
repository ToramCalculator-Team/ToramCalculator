# GameInputController

## 模块职责

`GameInputController` 接收 UI 或业务层产生的用户操作，并将输入交给 `GameSystemHost`。

1. 接收用户操作和游戏指令。
2. 调用宿主的输入入口提交输入。
3. 随模拟实例创建和销毁。

输入控制器不直接访问游戏系统或输入通道。宿主持有输入通道，并负责把输入传递给游戏系统。

## 理想结构

```typescript
interface GameInputSink {
  /**
   * 将用户输入交给游戏系统宿主。
   *
   * @param input 用户操作或游戏指令
   */
  submitInput(input: unknown): void;
}

class GameInputController {
  /**
   * 接收并转交一项用户输入。
   *
   * @param input 用户操作或游戏指令
   */
  receive(input: unknown): void;
}
```

## 关键设计决策

### 1. 控制器提交给宿主

数据流为 `用户输入 -> GameInputController -> GameSystemHost -> 输入通道 -> GameSystem`。宿主持有通道并向游戏系统提供读取端；同线程和跨线程只替换通道实现。
