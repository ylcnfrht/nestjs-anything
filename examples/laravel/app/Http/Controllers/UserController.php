<?php

namespace App\Http\Controllers;

use App\Models\User;

class UserController extends Controller
{
    public function show(string $id)
    {
        // findOrFail answers 404 when it's missing
        return User::findOrFail($id);
    }
}
