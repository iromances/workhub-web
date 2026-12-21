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
  readFlag: boolean
  readAt: string | null
  createdAt: string
}
