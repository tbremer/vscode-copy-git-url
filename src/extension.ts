// The module 'vscode' contains the VS Code extensibility API
// Import the module and reference it with the alias vscode in your code below
import * as vscode from 'vscode';
import * as path from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

interface GitRemoteInfo {
	provider: 'github' | 'gitlab' | 'bitbucket' | 'unknown';
	owner: string;
	repo: string;
	baseUrl: string;
}

async function execGit(cwd: string, args: string): Promise<string> {
	const { stdout } = await execAsync(`git ${args}`, { cwd });
	return stdout.trim();
}

function parseGitRemote(remoteUrl: string): GitRemoteInfo | null {
	// Remove .git suffix if present
	remoteUrl = remoteUrl.replace(/\.git$/, '');
	
	// Handle SSH URLs (git@github.com:owner/repo)
	const sshMatch = remoteUrl.match(/git@([^:]+):(.+)/);
	if (sshMatch) {
		const [, host, pathPart] = sshMatch;
		const [owner, repo] = pathPart.split('/');
		
		let provider: GitRemoteInfo['provider'] = 'unknown';
		if (host.includes('github.com')) {
			provider = 'github';
		} else if (host.includes('gitlab.com')) {
			provider = 'gitlab';
		} else if (host.includes('bitbucket.org')) {
			provider = 'bitbucket';
		}
		
		return { provider, owner, repo, baseUrl: `https://${host}/${owner}/${repo}` };
	}
	
	// Handle HTTPS URLs
	const httpsMatch = remoteUrl.match(/https?:\/\/([^\/]+)\/(.+?)\/(.+)/);
	if (httpsMatch) {
		const [, host, owner, repo] = httpsMatch;
		
		let provider: GitRemoteInfo['provider'] = 'unknown';
		if (host.includes('github.com')) {
			provider = 'github';
		} else if (host.includes('gitlab.com')) {
			provider = 'gitlab';
		} else if (host.includes('bitbucket.org')) {
			provider = 'bitbucket';
		}
		
		return { provider, owner, repo, baseUrl: `https://${host}/${owner}/${repo}` };
	}
	
	return null;
}

function buildProviderUrl(remoteInfo: GitRemoteInfo, ref: string, filePath: string, lineNumber?: number): string {
	const encodedPath = filePath.split('/').map(encodeURIComponent).join('/');
	
	switch (remoteInfo.provider) {
		case 'github':
			return `${remoteInfo.baseUrl}/blob/${ref}/${encodedPath}${lineNumber ? `#L${lineNumber}` : ''}`;
		case 'gitlab':
			return `${remoteInfo.baseUrl}/-/blob/${ref}/${encodedPath}${lineNumber ? `#L${lineNumber}` : ''}`;
		case 'bitbucket':
			return `${remoteInfo.baseUrl}/src/${ref}/${encodedPath}${lineNumber ? `#lines-${lineNumber}` : ''}`;
		default:
			return `${remoteInfo.baseUrl}/blob/${ref}/${encodedPath}`;
	}
}

async function getGitInfo(workspaceRoot: string, filePath: string): Promise<{ remoteInfo: GitRemoteInfo; hash: string; branch: string; trunk: string; relativePath: string } | null> {
	try {
		// Get remote URL
		const remoteUrl = await execGit(workspaceRoot, 'config --get remote.origin.url');
		const remoteInfo = parseGitRemote(remoteUrl);
		if (!remoteInfo) {
			return null;
		}
		
		// Get current commit hash
		const hash = await execGit(workspaceRoot, 'rev-parse HEAD');
		
		// Get current branch
		const branch = await execGit(workspaceRoot, 'rev-parse --abbrev-ref HEAD');
		
		// Get trunk branch (try main, then master)
		let trunk = 'main';
		try {
			await execGit(workspaceRoot, 'rev-parse --verify origin/main');
		} catch {
			try {
				await execGit(workspaceRoot, 'rev-parse --verify origin/master');
				trunk = 'master';
			} catch {
				trunk = 'main'; // fallback
			}
		}
		
		// Get relative path from repo root
		const repoRoot = await execGit(workspaceRoot, 'rev-parse --show-toplevel');
		const relativePath = path.relative(repoRoot, filePath).replace(/\\/g, '/');
		
		return { remoteInfo, hash, branch, trunk, relativePath };
	} catch (error) {
		return null;
	}
}

async function copyGitUrl(refType: 'hash' | 'branch' | 'trunk') {
	const editor = vscode.window.activeTextEditor;
	if (!editor) {
		vscode.window.showErrorMessage('No active file');
		return;
	}
	
	const filePath = editor.document.uri.fsPath;
	const workspaceFolder = vscode.workspace.getWorkspaceFolder(editor.document.uri);
	
	if (!workspaceFolder) {
		vscode.window.showErrorMessage('File is not in a workspace');
		return;
	}
	
	const gitInfo = await getGitInfo(workspaceFolder.uri.fsPath, filePath);
	if (!gitInfo) {
		vscode.window.showErrorMessage('Could not get git information');
		return;
	}
	
	const ref = refType === 'hash' ? gitInfo.hash : refType === 'branch' ? gitInfo.branch : gitInfo.trunk;
	const lineNumber = editor.selection.active.line + 1;
	const url = buildProviderUrl(gitInfo.remoteInfo, ref, gitInfo.relativePath, lineNumber);
	
	await vscode.env.clipboard.writeText(url);
	vscode.window.showInformationMessage(`Copied URL at ${refType}: ${url}`);
}

// This method is called when your extension is activated
// Your extension is activated the very first time the command is executed
export function activate(context: vscode.ExtensionContext) {

	// Use the console to output diagnostic information (console.log) and errors (console.error)
	// This line of code will only be executed once when your extension is activated
	console.log('Congratulations, your extension "copy-git-provider-url" is now active!');

	// The command has been defined in the package.json file
	// Now provide the implementation of the command with registerCommand
	// The commandId parameter must match the command field in package.json
	context.subscriptions.push(
		vscode.commands.registerCommand('copy-git-provider-url.copyAtHash', () => copyGitUrl('hash')),
		vscode.commands.registerCommand('copy-git-provider-url.copyAtBranch', () => copyGitUrl('branch')),
		vscode.commands.registerCommand('copy-git-provider-url.copyAtTrunk', () => copyGitUrl('trunk'))
	);
}

// This method is called when your extension is deactivated
export function deactivate() {}

