import type { ApiResponse, PageResponse } from '@/types/http'
import type { SkillDetail, SkillForm, SkillRef, SkillRefTarget, SkillSummary, SkillVersion, SkillVersionBody } from '@/types/skill'

import http from './http'

/**
 * 技能列表。scope 传 COMPANY / PERSONAL 只看一类；不传时公开技能和自己的私人技能都返回。
 * 别人的私人技能在任何情况下都查不到。
 */
export async function fetchSkills(params?: { scope?: string; keyword?: string; status?: string; page?: number; pageSize?: number }): Promise<PageResponse<SkillSummary>> {
  const response = await http.get<ApiResponse<PageResponse<SkillSummary>>>('/skills', { params })
  return response.data.data
}

export async function fetchSkill(id: number): Promise<SkillDetail> {
  const response = await http.get<ApiResponse<SkillDetail>>(`/skills/${id}`)
  return response.data.data
}

export async function fetchSkillVersions(id: number): Promise<SkillVersion[]> {
  const response = await http.get<ApiResponse<SkillVersion[]>>(`/skills/${id}/versions`)
  return response.data.data
}

/** 某一版的正文：回退前先看看那一版写的是什么。 */
export async function fetchSkillVersionBody(id: number, versionNo: number): Promise<SkillVersionBody> {
  const response = await http.get<ApiResponse<SkillVersionBody>>(`/skills/${id}/versions/${versionNo}`)
  return response.data.data
}

export async function fetchSkillRefs(id: number): Promise<SkillRef[]> {
  const response = await http.get<ApiResponse<SkillRef[]>>(`/skills/${id}/refs`)
  return response.data.data
}

/** 可被引用的对象：AI 场景和数字员工，以及它们各自已经绑定的技能。 */
export async function fetchSkillRefTargets(): Promise<SkillRefTarget[]> {
  const response = await http.get<ApiResponse<SkillRefTarget[]>>('/skills/ref-targets')
  return response.data.data
}

export async function createSkill(form: SkillForm): Promise<SkillDetail> {
  const response = await http.post<ApiResponse<SkillDetail>>('/skills', form)
  return response.data.data
}

export async function updateSkill(id: number, expectedVersion: number, form: SkillForm): Promise<SkillDetail> {
  const response = await http.put<ApiResponse<SkillDetail>>(`/skills/${id}`, { ...form, expectedVersion })
  return response.data.data
}

export async function setSkillStatus(id: number, status: 'ENABLED' | 'DISABLED', expectedVersion: number): Promise<SkillDetail> {
  const response = await http.post<ApiResponse<SkillDetail>>(`/skills/${id}/status`, { status, expectedVersion })
  return response.data.data
}

/** 私人技能发布为公开技能。 */
export async function publishSkill(id: number, expectedVersion: number): Promise<SkillDetail> {
  const response = await http.post<ApiResponse<SkillDetail>>(`/skills/${id}/publish`, { expectedVersion })
  return response.data.data
}

/**
 * 复制成自己的私人技能。目录名不传就沿用原目录名，自己已经占用时后端自动加 -copy 后缀；
 * 想发布一个公开技能里已经有人用过的目录名，就在这里换一个。
 */
export async function copySkill(id: number, options?: { skillCode?: string; name?: string }): Promise<SkillDetail> {
  const response = await http.post<ApiResponse<SkillDetail>>(`/skills/${id}/copy`, options ?? {})
  return response.data.data
}

/** 回退到某个版本：把那个版本的正文复制成一个新版本。 */
export async function rollbackSkill(id: number, versionNo: number, changeNote: string, expectedVersion: number): Promise<SkillDetail> {
  const response = await http.post<ApiResponse<SkillDetail>>(`/skills/${id}/rollback`, { versionNo, changeNote, expectedVersion })
  return response.data.data
}

export async function addSkillRef(id: number, refType: 'AI_SCENE' | 'AGENT', refKey: string): Promise<void> {
  await http.post<ApiResponse<void>>(`/skills/${id}/refs`, { refType, refKey })
}

export async function removeSkillRef(id: number, refId: number): Promise<void> {
  await http.delete<ApiResponse<void>>(`/skills/${id}/refs/${refId}`)
}

/** 下载 SKILL.md：文件头加正文。 */
export async function exportSkill(id: number): Promise<string> {
  const response = await http.get<ApiResponse<string>>(`/skills/${id}/export`)
  return response.data.data
}
