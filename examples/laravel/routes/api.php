<?php

use App\Http\Controllers\PostController;
use App\Http\Controllers\UserController;
use Illuminate\Support\Facades\Route;

Route::get('/health', fn () => ['ok' => true]);

Route::prefix('v1')->group(function () {
    Route::get('/users/{id}', [UserController::class, 'show']);
    Route::apiResource('posts', PostController::class)->only(['index', 'store']);
});
