import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AuthWorkspace } from '../../common/decorators/auth-workspace.decorator';
import { Workspace } from '@docmost/db/types/entity.types';
import { McpService } from './mcp.service';

interface JsonRpcRequest {
  jsonrpc: string;
  id?: string | number;
  method: string;
  params?: any;
}

@UseGuards(JwtAuthGuard)
@Controller('mcp')
export class McpController {
  constructor(private readonly mcpService: McpService) {}

  @HttpCode(HttpStatus.OK)
  @Post()
  async handleMcpRequest(
    @AuthWorkspace() workspace: Workspace,
    @Body() body: JsonRpcRequest,
  ) {
    this.mcpService.requireMcp(workspace);

    const { id, method, params } = body;

    switch (method) {
      case 'initialize':
        return this.handleInitialize(id);

      case 'tools/list':
        return this.handleToolsList(id);

      case 'tools/call':
        return this.handleToolsCall(id, params, workspace.id);

      case 'notifications/initialized':
        return { jsonrpc: '2.0', id };

      default:
        return {
          jsonrpc: '2.0',
          id,
          error: {
            code: -32601,
            message: `Method not found: ${method}`,
          },
        };
    }
  }

  private handleInitialize(id?: string | number) {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        serverInfo: {
          name: 'Docmost MCP Server',
          version: '1.0.0',
        },
        capabilities: {
          tools: {},
        },
      },
    };
  }

  private handleToolsList(id?: string | number) {
    const tools = this.mcpService.getToolDefinitions();
    return {
      jsonrpc: '2.0',
      id,
      result: { tools },
    };
  }

  private async handleToolsCall(
    id: string | number | undefined,
    params: any,
    workspaceId: string,
  ) {
    const { name, arguments: args } = params || {};

    const result = await this.mcpService.callTool(
      name,
      args || {},
      workspaceId,
    );

    return {
      jsonrpc: '2.0',
      id,
      result,
    };
  }
}
