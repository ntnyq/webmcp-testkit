---
layout: home

hero:
  name: webmcp-testkit
  text: 在测试中调用 WebMCP 工具
  tagline: 将工具注册到独立的测试环境，检查返回值、业务状态和调用记录。
  image:
    src: /logo.svg
    alt: webmcp-testkit
  actions:
    - theme: brand
      text: 编写第一个测试
      link: /zh/guide/
    - theme: alt
      text: 查看运行器示例
      link: /zh/guide/examples

features:
  - title: 校验输入和输出
    details: 使用 JSON Schema 2020-12 检查输入和声明了 Schema 的输出。输入校验失败时，工具不会执行。
    link: /zh/api/validation
    linkText: 查看校验错误
  - title: 隔离并发测试
    details: 每个测试都有独立的注册表和调用记录，可以并发注册同名工具。
    link: /zh/guide/runners
    linkText: 选择运行器
  - title: 检查工具生命周期
    details: 跟踪注册和卸载，测试取消与超时。测试结束时，运行器适配器会报告尚未完成的调用。
    link: /zh/contributing/architecture
    linkText: 阅读架构说明
---
