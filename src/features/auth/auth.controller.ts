import { Body, Controller, Get, HttpCode, Ip, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  // FacebookOAuthCallbackGuard, // Facebook login disabled
  // FacebookOAuthStartGuard,
  GoogleOAuthCallbackGuard,
  GoogleOAuthStartGuard,
} from '@packages/guards/oauth-state.guard';
import {
  ApiTags,
  ApiOperation,
  ApiBody,
  ApiResponse as SwaggerResponse,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { StatusCodes } from 'http-status-codes';
import type { Request, Response } from 'express';
import {
  forgotPasswordSchema,
  loginSchema,
  loginByUserCodeSchema,
  refreshTokenBodySchema,
  type RegisterDto,
  RegisterResponseDto,
  registerSchema,
  type ForgotPasswordDto,
  type ForgotPasswordResponseDto,
  type LoginByUserCodeDto,
  type LoginDto,
  type LoginResponseDto,
  type RefreshTokenBodyDto,
  resendVerifyEmailSchema,
  type ResendVerifyEmailDto,
  verifyResetOtpSchema,
  type VerifyResetOtpDto,
  type VerifyResetOtpResponseDto,
  resetPasswordSchema,
  type ResetPasswordDto,
  ResetPasswordResponseDto,
} from '@packages/entities/auth';
import { ApiResponse, Public } from '@packages/decorators';
import { ZodValidationPipe } from '@packages/pipes';
import { readRefreshCookie, setRefreshCookie } from '@packages/helpers/refresh-cookie.helper';
// import type { FacebookProfile } from '@packages/strategy'; // Facebook login disabled
import type { GoogleProfile } from '@packages/strategy';
import { AuthService } from './auth.service';

type RequestWithGoogleProfile = Request & { user: GoogleProfile };
// type RequestWithFacebookProfile = Request & { user: FacebookProfile };

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly configService: ConfigService,
  ) {}

  // TODO : register user ...
  @Public()
  @ApiBearerAuth('access-token')
  @Post('register')
  @HttpCode(StatusCodes.CREATED)
  @ApiOperation({
    summary: 'Register a new user',
    description: 'Create a new user account with email and password',
  })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['email', 'password', 'firstName', 'lastName'],
      properties: {
        email: { type: 'string', format: 'email', example: 'user@example.com' },
        username: { type: 'string', example: 'johndoe' },
        password: { type: 'string', minLength: 8, maxLength: 100, example: 'Password123!' },
        firstName: { type: 'string', minLength: 1, maxLength: 25, example: 'John' },
        lastName: { type: 'string', minLength: 1, maxLength: 25, example: 'Doe' },
      },
    },
  })
  @SwaggerResponse({ status: 200, description: 'Registration successful' })
  @ApiResponse({ statusCode: StatusCodes.CREATED, message: 'Registration successful' })
  async register(
    @Body(new ZodValidationPipe<RegisterDto>(registerSchema))
    registerDto: RegisterDto,
  ): Promise<RegisterResponseDto> {
    return this.authService.registerService(registerDto);
  }

  //TODO : login user ...
  @Public()
  @Post('login')
  @HttpCode(StatusCodes.OK)
  @ApiOperation({
    summary: 'Login with email',
    description: 'Authenticate using email and password',
  })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['email', 'password'],
      properties: {
        email: { type: 'string', format: 'email', example: 'dang04223@gmail.com' },
        password: { type: 'string', minLength: 8, maxLength: 100, example: 'Admin@123456' },
      },
    },
  })
  @SwaggerResponse({
    status: 200,
    description: 'Login successful',
    schema: {
      type: 'object',
      properties: {
        accessToken: { type: 'string' },
        refreshToken: { type: 'string' },
        user: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            email: { type: 'string', format: 'email' },
            userCode: { type: 'string', nullable: true },
            username: { type: 'string' },
          },
        },
      },
    },
  })
  @SwaggerResponse({ status: 401, description: 'Invalid credentials' })
  @ApiResponse({ statusCode: StatusCodes.OK, message: 'Login successful' })
  async login(
    @Body(new ZodValidationPipe<LoginDto>(loginSchema))
    loginDto: LoginDto,
    // Keys the lockout counter per client IP; without it everyone shares one "unknown" bucket.
    @Ip() clientIp: string,
  ): Promise<LoginResponseDto> {
    return this.authService.loginService(loginDto, clientIp);
  }

  // TODO : login with usercode ...
  @Public()
  @Post('loginByUserCode')
  @HttpCode(StatusCodes.OK)
  @ApiOperation({
    summary: 'Login with user code',
    description: 'Authenticate using user code and role',
  })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['userCode', 'password', 'role'],
      properties: {
        userCode: { type: 'string', maxLength: 6, example: 'ABC123' },
        password: { type: 'string', maxLength: 100, example: 'Password123!' },
        role: { type: 'string', enum: ['PARENT', 'STUDENT'], example: 'STUDENT' },
      },
    },
  })
  @SwaggerResponse({
    status: 200,
    description: 'Login successful',
    schema: {
      type: 'object',
      properties: {
        accessToken: { type: 'string' },
        refreshToken: { type: 'string' },
        user: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            email: { type: 'string', format: 'email' },
            userCode: { type: 'string', nullable: true },
            username: { type: 'string' },
          },
        },
      },
    },
  })
  @SwaggerResponse({ status: 401, description: 'Invalid credentials' })
  @ApiResponse({ statusCode: StatusCodes.OK, message: 'Login successful' })
  async loginByUserCode(
    @Body(new ZodValidationPipe<LoginByUserCodeDto>(loginByUserCodeSchema))
    dto: LoginByUserCodeDto,
    @Ip() clientIp: string,
  ): Promise<LoginResponseDto> {
    return this.authService.loginByUserCodeService(dto, clientIp);
  }

  // TODO : refresh token ...
  @Public()
  @Post('refresh')
  @HttpCode(StatusCodes.OK)
  @ApiOperation({
    summary: 'Refresh tokens',
    description: 'Get new access and refresh tokens using a valid refresh token',
  })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        refreshToken: {
          type: 'string',
          description:
            'Refresh token issued during login. Optional when the httpOnly `refresh_token` cookie is sent.',
        },
      },
    },
  })
  @SwaggerResponse({ status: 200, description: 'Token refreshed successfully' })
  @SwaggerResponse({ status: 401, description: 'Invalid or expired refresh token' })
  @ApiResponse({ statusCode: StatusCodes.OK, message: 'Token refreshed' })
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() rawBody: unknown,
  ): Promise<unknown> {
    // Sign-in (Google/Facebook) leaves the refresh token only in the httpOnly cookie, so read it
    // first, like the gateway does, and rotate the cookie. A body token is still accepted for clients
    // that keep it themselves; those get the new refresh token back in the body as before.
    const cookieToken = readRefreshCookie(req);
    if (cookieToken) {
      const { refreshToken, ...body } = await this.authService.refreshTokens({
        refreshToken: cookieToken,
      });
      setRefreshCookie(res, refreshToken, this.configService);
      return body;
    }
    const body = new ZodValidationPipe<RefreshTokenBodyDto>(refreshTokenBodySchema).transform(
      rawBody,
    );
    return this.authService.refreshTokens(body);
  }

  @Public()
  @Post('forgotPassword')
  @HttpCode(StatusCodes.OK)
  @ApiOperation({ summary: 'Forgot password', description: 'Request a password reset email' })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        email: { type: 'string', format: 'email', example: 'user@example.com' },
        key: {
          type: 'string',
          format: 'uuid',
          description: 'Key from a previous call; resends the code without the email',
        },
      },
    },
  })
  @SwaggerResponse({ status: 200, description: 'Reset code sent if the email is registered' })
  @ApiResponse({ statusCode: StatusCodes.OK, message: 'Forgot password successful' })
  forgotPassword(
    @Body(new ZodValidationPipe<ForgotPasswordDto>(forgotPasswordSchema))
    forgotPasswordDto: ForgotPasswordDto,
  ): Promise<ForgotPasswordResponseDto> {
    return this.authService.forgotPasswordService(forgotPasswordDto);
  }

  // Sends the verification mail again. Same answer whatever the address; only an unverified account gets mail.
  @Post('resendVerifyEmail')
  @HttpCode(StatusCodes.OK)
  @Public()
  @ApiResponse({ statusCode: StatusCodes.OK, message: 'Request received' })
  resendVerifyEmail(
    @Body(new ZodValidationPipe<ResendVerifyEmailDto>(resendVerifyEmailSchema))
    dto: ResendVerifyEmailDto,
  ) {
    return this.authService.resendVerifyEmailService(dto);
  }

  @Public()
  @Post('verifyResetOtp')
  @HttpCode(StatusCodes.OK)
  @ApiOperation({
    summary: 'Verify reset code',
    description:
      'Check the 6-digit reset code before asking for a new password. The code is not used up.',
  })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['key', 'otp'],
      properties: {
        key: {
          type: 'string',
          format: 'uuid',
          description: 'Key returned by forgot-password',
        },
        otp: { type: 'string', pattern: '^\\d{6}$', example: '482931' },
      },
    },
  })
  @SwaggerResponse({ status: 200, description: 'Code is correct' })
  @SwaggerResponse({ status: 400, description: 'Code invalid or expired' })
  @SwaggerResponse({ status: 429, description: 'Too many attempts' })
  @ApiResponse({ statusCode: StatusCodes.OK, message: 'Reset code verified' })
  verifyResetOtp(
    @Body(new ZodValidationPipe<VerifyResetOtpDto>(verifyResetOtpSchema))
    dto: VerifyResetOtpDto,
  ): Promise<VerifyResetOtpResponseDto> {
    return this.authService.verifyResetOtpService(dto);
  }

  @Public()
  @ApiBearerAuth('access-token')
  @Post('resetPassword')
  @HttpCode(StatusCodes.OK)
  @ApiOperation({
    summary: 'Reset password',
    description: 'Reset password using the 6-digit code from the reset email',
  })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['key', 'otp', 'password', 'confirmPassword'],
      properties: {
        key: {
          type: 'string',
          format: 'uuid',
          description: 'Key returned by forgot-password',
        },
        otp: {
          type: 'string',
          pattern: '^\\d{6}$',
          example: '482931',
          description: '6-digit code from the reset email (valid 5 minutes, 5 attempts)',
        },
        password: { type: 'string', minLength: 8, maxLength: 100, example: 'NewPass123!' },
        newPassword: {
          type: 'string',
          minLength: 8,
          maxLength: 100,
          description: 'Alias for password',
        },
        confirmPassword: { type: 'string', minLength: 8, maxLength: 100, example: 'NewPass123!' },
      },
    },
  })
  @SwaggerResponse({ status: 200, description: 'Password reset successful' })
  @SwaggerResponse({
    status: 400,
    description: 'Code invalid or expired (validation errors are 422)',
  })
  @ApiResponse({ statusCode: StatusCodes.OK, message: 'Reset password successful' })
  resetPassword(
    @Body(new ZodValidationPipe<ResetPasswordDto>(resetPasswordSchema))
    resetPasswordDto: ResetPasswordDto,
  ): Promise<ResetPasswordResponseDto> {
    return this.authService.resetPasswordService(resetPasswordDto);
  }

  @Public()
  @Get('google')
  @UseGuards(GoogleOAuthStartGuard)
  @ApiOperation({
    summary: 'Google OAuth login',
    description: 'Redirect to Google consent screen for authentication',
  })
  @SwaggerResponse({ status: 302, description: 'Redirects to Google' })
  googleAuth(): void {
    // Guard redirects to Google's consent screen; no body to return.
  }

  @Public()
  @Get('google/callback')
  @UseGuards(GoogleOAuthCallbackGuard)
  @ApiOperation({
    summary: 'Google OAuth callback',
    description: 'Handle Google OAuth callback and return JWT tokens',
  })
  @SwaggerResponse({
    status: 302,
    description:
      'Redirects to the frontend with the access token in the URL fragment (#accessToken=...). The refresh token is set as an httpOnly cookie.',
  })
  async googleAuthCallback(
    @Req() req: RequestWithGoogleProfile,
    @Res() res: Response,
  ): Promise<void> {
    const { accessToken, refreshToken } = await this.authService.googleLoginService(req.user);

    const redirectBase =
      this.configService.get<string>('GOOGLE_OAUTH_REDIRECT_URL') ??
      'http://localhost:3000/oauth/callback';
    // The refresh token never travels in the URL: it is set as an httpOnly cookie on this response.
    // The access token goes in the fragment, which browsers do not send to servers or in Referer.
    setRefreshCookie(res, refreshToken, this.configService);
    const redirectUrl = new URL(redirectBase);
    redirectUrl.hash = new URLSearchParams({ accessToken }).toString();

    res.redirect(redirectUrl.toString());
  }

  // TEMPORARILY DISABLED: Facebook login. Uncomment this block and the Facebook imports/types
  // (and FacebookStrategy in auth.module.ts) to re-enable.
  // // GET /auth/facebook
  // @Public()
  // @Get('facebook')
  // @UseGuards(FacebookOAuthStartGuard)
  // @ApiOperation({
  //   summary: 'Facebook OAuth login',
  //   description: 'Redirect to Facebook consent screen for authentication',
  // })
  // @SwaggerResponse({ status: 302, description: 'Redirects to Facebook' })
  // facebookAuth(): void {
  //   // Guard redirects to Facebook's consent screen; no body to return.
  // }
  //
  // // GET /auth/facebook/callback
  // @Public()
  // @Get('facebook/callback')
  // @UseGuards(FacebookOAuthCallbackGuard)
  // @ApiOperation({
  //   summary: 'Facebook OAuth callback',
  //   description: 'Handle Facebook OAuth callback and return JWT tokens',
  // })
  // @SwaggerResponse({
  //   status: 302,
  //   description:
  //     'Redirects to the frontend with the access token in the URL fragment (#accessToken=...). The refresh token is set as an httpOnly cookie.',
  // })
  // async facebookAuthCallback(
  //   @Req() req: RequestWithFacebookProfile,
  //   @Res() res: Response,
  // ): Promise<void> {
  //   const { accessToken, refreshToken } = await this.authService.facebookLoginService(req.user);
  //
  //   const redirectBase =
  //     this.configService.get<string>('FACEBOOK_OAUTH_REDIRECT_URL') ??
  //     this.configService.get<string>('GOOGLE_OAUTH_REDIRECT_URL') ??
  //     'http://localhost:3000/oauth/callback';
  //   // The refresh token never travels in the URL: it is set as an httpOnly cookie on this response.
  //   // The access token goes in the fragment, which browsers do not send to servers or in Referer.
  //   setRefreshCookie(res, refreshToken, this.configService);
  //   const redirectUrl = new URL(redirectBase);
  //   redirectUrl.hash = new URLSearchParams({ accessToken }).toString();
  //
  //   res.redirect(redirectUrl.toString());
  // }
}
