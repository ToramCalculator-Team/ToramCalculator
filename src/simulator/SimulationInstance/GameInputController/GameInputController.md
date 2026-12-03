# GameInputController

## 模块职责

`GameInputController` 接收 UI 或业务层产生的用户操作，把输入发布到输入缓冲。

1. 创建输入缓冲并持有写入端；缓冲在实例创建时交给宿主。
2. 接收用户操作和游戏指令，写入最新输入。
3. 随模拟实例创建和销毁。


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
   * 接收一项用户输入并写入输入缓冲。
   *
   * @param input 用户操作或游戏指令
   */
  receive(input: unknown): void;

  /** 释放输入缓冲。 */
  dispose(): void;
}
```

## 关键设计决策

### 1. 输入控制器创建输入缓冲

输入缓冲由输入控制器创建并持有写入端，宿主持有读取端并交给游戏系统。写入端与读取端的布局由输入控制器和游戏实现约定。

### 2. 输入发布直接写共享内存

用户输入写入共享内存缓冲。两种执行位置使用同一条写入路径；输入发布与生命周期命令消息相互独立。
