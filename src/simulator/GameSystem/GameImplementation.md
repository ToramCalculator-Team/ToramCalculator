# GameImplementation（游戏实现）

## 模块职责

游戏实现是一个具体游戏接入模拟系统的工厂。模拟系统通过它构造输入读取端、游戏系统与交互式观察者，不引用具体游戏的类型。

1. 为交互式模拟创建读取输入缓冲的读取端。
2. 按执行环境构造游戏系统。
3. 按消费端声明创建状态采集器或事件采集器。

## 理想结构

```typescript
interface GameImplementation {
  /**
   * 创建实时输入读取端。
   *
   * @param buffer 输入控制器创建的输入缓冲
   */
  createInputReader(buffer: SharedArrayBuffer): GameInputReader;

  /**
   * 构造游戏系统。
   *
   * @param environment 推进方式、输入读取端与初始状态
   */
  createGameSystem(environment: GameSystemEnvironment): GameSystem;

  /**
   * 按消费端声明创建交互式观察者。
   *
   * @param gameSystem 被观察的游戏系统
   * @param declaration 数据选择与发布配置
   */
  createObserver(gameSystem: GameSystem, declaration: ObserverDeclaration): GameObserver;
}

/** 游戏实现注册表：游戏实现标识到游戏实现的映射，由应用装配。 */
type GameImplementationRegistry = Readonly<Record<string, GameImplementation>>;
```

## 关键设计决策

### 1. 输入的两种类型由模拟系统规定

一项输入是状态或命令：状态取最新值，命令逐条消费。模拟系统规定这层分类与读取快照的形状，负载的内容由游戏定义。批量模拟的脚本读取端因此由模拟系统实现，游戏实现只提供读取共享缓冲的实时读取端，缓冲布局由它与输入控制器的写入方式约定。

### 2. 记录器与终止观察者由模拟系统提供

批量模拟的记录器与终止观察者只依赖游戏系统契约，与具体游戏无关。交互式采集器要写共享缓冲，布局由游戏实现与消费端约定，由游戏实现创建。
