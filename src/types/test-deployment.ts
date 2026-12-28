export interface TestDeploymentRequest { bindingId: string; intakeIds: number[]; previousId?: string }
/** platform、jobParameters 为空即旧环境任务：进程部署在主机上，参数名固定。 */
export interface TestDeploymentBinding {
 id: string; businessLineCode: string; systemName: string; environmentCode: string;
 jobName: string; deployTarget: string; serverAddress: string; publicBranch: string;
 projectPath?: string | null; instanceId?: string | null; baseUrl?: string | null; enabled?: boolean;
 platform?: 'VM' | 'K8S' | null; jobParameters?: TestDeploymentJobParameters | null;
}
/** 容器任务的参数名；环境参数的取值恒为 deployTarget（即命名空间）。 */
export interface TestDeploymentJobParameters {
 branch?: string | null; environment?: string | null; publicBranches?: Record<string, string> | null; fixed?: Record<string, string> | null;
}
export interface TestDeployment {
 id: string; intakeId: number; status: string; buildNumber: number | null; buildUrl: string | null;
 actualSha: string | null; message: string | null; createdAt: string;
 plan: { binding: TestDeploymentBinding; branch: string; expectedSha: string | null;
 sources: { intakeId: number; name: string; branch: string; sha: string }[] };
}
