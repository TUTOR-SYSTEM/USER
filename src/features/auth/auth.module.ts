import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { UserModule } from '../user/user.module';
import { AuthController } from './auth.controller';
import { AuthRpcController } from './auth.rpc.controller';
import { AuthService } from './auth.service';
import { getJwtModuleOptionsFromConfig } from '@packages/configs/jwt-sign.config';
// import { FacebookStrategy } from '@packages/strategy'; // Facebook login disabled
import { GoogleStrategy } from '@packages/strategy';

@Module({
  imports: [
    UserModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => getJwtModuleOptionsFromConfig(configService),
    }),
  ],
  controllers: [AuthController, AuthRpcController],
  providers: [AuthService, GoogleStrategy /* , FacebookStrategy */],
  exports: [AuthService],
})
export class AuthModule {}
