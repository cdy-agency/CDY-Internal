import {
  Body,
  Controller,
  Get,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ReserveType } from '@prisma/client';
import { RequirePermission } from '../../auth/decorators/require-permission.decorator';
import { CurrentUser, JwtPayload } from '../../auth/decorators/current-user.decorator';
import { DepositDto } from './dto/deposit.dto';
import { WithdrawDto } from './dto/withdraw.dto';
import { CreateReserveAccountDto, UpdateReserveAccountDto } from './dto/reserve-account.dto';
import { ReserveService } from './reserve.service';

@ApiTags('finance/reserve')
@ApiBearerAuth()
@Controller('finance/reserve')
export class ReserveController {
  constructor(private readonly reserveService: ReserveService) {}

  @Get()
  @RequirePermission('finance.reserve', 'read')
  @ApiOperation({ summary: 'Get reserve account with recent transactions' })
  async getAccount() {
    const data = await this.reserveService.getAccount();
    return { data, statusCode: HttpStatus.OK };
  }

  @Get('transactions')
  @RequirePermission('finance.reserve', 'read')
  @ApiOperation({ summary: 'Get reserve transaction history with filters' })
  async getTransactions(
    @Query('type') type?: ReserveType,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('reserveAccountId') reserveAccountId?: string,
  ) {
    const data = await this.reserveService.getTransactions({ type, from, to, reserveAccountId });
    return { data, statusCode: HttpStatus.OK };
  }

  @Get('summary')
  @RequirePermission('finance.reserve', 'read')
  @ApiOperation({ summary: 'Get reserve monthly summary' })
  async getSummary() {
    const data = await this.reserveService.getMonthlySummary();
    return { data, statusCode: HttpStatus.OK };
  }

  @Get('accounts')
  @RequirePermission('finance.reserve', 'read')
  @ApiOperation({ summary: 'List reserve accounts with balance, deposited and withdrawn totals' })
  async listAccounts(@Query('includeInactive') includeInactive?: string) {
    const data = await this.reserveService.listAccounts(includeInactive === 'true');
    return { data, statusCode: HttpStatus.OK };
  }

  @Get('accounts/:id')
  @RequirePermission('finance.reserve', 'read')
  @ApiOperation({ summary: 'Reserve account with full transaction history' })
  async getAccountById(@Param('id') id: string) {
    const data = await this.reserveService.getAccountById(id);
    return { data, statusCode: HttpStatus.OK };
  }

  @Post('accounts')
  @RequirePermission('finance.reserve', 'write')
  @ApiOperation({ summary: 'Create a reserve account' })
  async createAccount(@Body() dto: CreateReserveAccountDto, @CurrentUser() user: JwtPayload) {
    const data = await this.reserveService.createAccount(dto, user.sub, user.email);
    return { data, message: 'Reserve account created', statusCode: HttpStatus.CREATED };
  }

  @Patch('accounts/:id')
  @RequirePermission('finance.reserve', 'write')
  @ApiOperation({ summary: 'Update or deactivate a reserve account' })
  async updateAccount(
    @Param('id') id: string,
    @Body() dto: UpdateReserveAccountDto,
    @CurrentUser() user: JwtPayload,
  ) {
    const data = await this.reserveService.updateAccount(id, dto, user.sub, user.email);
    return { data, message: 'Reserve account updated', statusCode: HttpStatus.OK };
  }

  @Post('deposit')
  @RequirePermission('finance.reserve', 'write')
  @ApiOperation({ summary: 'Deposit into the reserve fund' })
  async deposit(
    @Body() dto: DepositDto,
    @CurrentUser() user: JwtPayload,
  ) {
    const data = await this.reserveService.deposit(dto, user.sub, user.email);
    return { data, message: 'Deposit recorded', statusCode: HttpStatus.CREATED };
  }

  @Post('withdraw')
  @RequirePermission('finance.reserve', 'write')
  @ApiOperation({ summary: 'Withdraw from the reserve fund' })
  async withdraw(
    @Body() dto: WithdrawDto,
    @CurrentUser() user: JwtPayload,
  ) {
    const data = await this.reserveService.withdraw(dto, user.sub, user.email);
    return { data, message: 'Withdrawal recorded', statusCode: HttpStatus.CREATED };
  }
}
