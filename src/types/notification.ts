export interface NotificationItem {
  id: number
  recipientUserName: string
  notificationType: string
  title: string
  content: string | null
  businessLineCode: string | null
  /** 业务线名称；旧后端不带，页面上只显示编码。 */
  businessLineName?: string | null
  environmentCode: string | null
  /** 点击后要跳到的前端路由（可带查询参数），例如 /demands/my-requests?requestId=12；旧后端或不需要跳转的通知没有这个字段。 */
  targetPath?: string | null
  readFlag: boolean
  readAt: string | null
  createdAt: string
}
