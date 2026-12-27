import { Copy, Plug } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"

type ConnectDrawerProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  baseUrl: string
  apiKey: string
  modelAlias: string
  onCopy: (text: string, label: string) => void
}

export function ConnectDrawer({ open, onOpenChange, baseUrl, apiKey, modelAlias, onCopy }: ConnectDrawerProps) {
  const key = apiKey || "sk-gw-你的网关密钥"
  const model = modelAlias || "auto"
  const quotedModel = JSON.stringify(model)
  const quotedKey = JSON.stringify(key)
  const shell = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'"

  const curl = `curl ${baseUrl}/chat/completions \\
  -H ${shell(`Authorization: Bearer ${key}`)} \\
  -H "Content-Type: application/json" \\
  -d ${shell(JSON.stringify({ model, messages: [{ role: "user", content: "你好" }], stream: false }, null, 2))}`

  const python = `from openai import OpenAI

client = OpenAI(
    base_url="${baseUrl}",
    api_key=${quotedKey},
)

resp = client.chat.completions.create(
    model=${quotedModel},
    messages=[{"role": "user", "content": "你好"}],
    stream=False,
)
print(resp.choices[0].message.content)`

  const node = `import OpenAI from "openai"

const client = new OpenAI({
  baseURL: "${baseUrl}",
  apiKey: ${quotedKey},
})

const resp = await client.chat.completions.create({
  model: ${quotedModel},
  messages: [{ role: "user", content: "你好" }],
  stream: true,
})
for await (const chunk of resp) process.stdout.write(chunk.choices[0]?.delta?.content ?? "")`

  const env = `# OpenAI SDK 使用带 /v1 的地址，模型名由调用方读取
export OPENAI_BASE_URL=${shell(baseUrl)}
export OPENAI_API_KEY=${shell(key)}
export OPENAI_MODEL=${shell(model)}`

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[86vh] max-w-3xl grid-cols-1 overflow-y-auto [overflow-wrap:anywhere]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Plug className="h-4 w-4 text-primary" />
            接入示例
          </DialogTitle>
          <DialogDescription>
            任何 OpenAI 兼容的 agent / SDK 都能接。地址填 {baseUrl}，密钥用网关密钥，模型名填 {model}。
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-sm border border-border bg-background px-3 py-2 font-mono text-xs text-muted-foreground">
          base_url · {baseUrl}
          <br />
          api_key · {apiKey ? "已设置（可在概览卡片中复制）" : "请先在网关设置中生成密钥"}
        </div>

        <Tabs defaultValue="curl" className="mt-2">
          <TabsList className="grid h-auto w-full grid-cols-2 sm:grid-cols-4">
            <TabsTrigger value="curl">curl</TabsTrigger>
            <TabsTrigger value="python">Python</TabsTrigger>
            <TabsTrigger value="node">Node</TabsTrigger>
            <TabsTrigger value="env">agent 环境变量</TabsTrigger>
          </TabsList>

          {[
            { value: "curl", label: "curl 示例", code: curl },
            { value: "python", label: "Python 示例", code: python },
            { value: "node", label: "Node 示例", code: node },
            { value: "env", label: "环境变量示例", code: env },
          ].map((item) => (
            <TabsContent key={item.value} value={item.value} className="mt-2 min-w-0 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
                  {item.label}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 font-mono text-xs text-primary"
                  onClick={() => onCopy(item.code, item.label)}
                >
                  <Copy className="mr-1 h-3 w-3" />
                  复制
                </Button>
              </div>
              <pre className="overflow-x-auto rounded-sm border border-border bg-card p-3 font-mono text-xs leading-relaxed text-card-foreground">
                {item.code}
              </pre>
            </TabsContent>
          ))}
        </Tabs>

        <div className="mt-2 space-y-1 rounded-sm border border-border bg-background px-3 py-2 text-xs leading-relaxed text-muted-foreground">
          <p>
            <span className="font-mono text-foreground">流式</span>：每个请求自己在 body 里写{" "}
            <span className="font-mono">"stream": true</span>  请求事件流，需要网关与上游同时支持；默认整段返回。
          </p>
          <p>
            <span className="font-mono text-foreground">图片</span>：content 里放{" "}
            <span className="font-mono">{"{type:\"image_url\", image_url:{url:\"...\"}}"}</span>
            ，网关会只走标了「图片✓」的节点。
          </p>
          <p>
            <span className="font-mono text-foreground">模型名</span>：填 auto 使用默认链路；填链路别名使用指定链路。
          </p>
        </div>
      </DialogContent>
    </Dialog>
  )
}
