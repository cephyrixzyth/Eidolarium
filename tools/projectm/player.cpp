// The small C interface between projectM and milk-projectm.js. Built by build.sh.
// SPDX-License-Identifier: LGPL-2.1-or-later
#include <MilkdropPreset/PerFrameContext.hpp>
#include <TimeKeeper.hpp>
#include <projectM-4/projectM.h>

#include <emscripten.h>
#include <string>

extern "C" {
extern int eidolarium_loop_budget;

static std::string problem;
static void failed(const char*, const char* message, void*)
{
    problem = message && *message ? message : "The preset could not be read.";
}

// The WebGL context to use is made current by the page before every call.
EMSCRIPTEN_KEEPALIVE projectm_handle player_create(int width, int height, int meshX, int meshY, double time)
{
    libprojectM::TimeKeeper::hostTime = time;
    auto* player = projectm_create();
    if (!player)
    {
        return nullptr;
    }
    projectm_set_preset_switch_failed_event_callback(player, failed, nullptr);
    projectm_set_window_size(player, width, height);
    projectm_set_mesh_size(player, meshX, meshY);
    projectm_set_hard_cut_enabled(player, false);
    projectm_set_preset_duration(player, 1e9);
    projectm_set_preset_locked(player, true);
    const char* textures[] = {"/textures"};
    projectm_set_texture_search_paths(player, textures, 1);
    return player;
}

// Returns an empty text, or what went wrong.
EMSCRIPTEN_KEEPALIVE const char* player_load(projectm_handle player, const char* source, int loops)
{
    problem.clear();
    eidolarium_loop_budget = loops;
    projectm_load_preset_data(player, source, false);
    if (problem.empty() && eidolarium_loop_budget <= 0)
    {
        problem = "Its equations loop for too long.";
    }
    return problem.c_str();
}

EMSCRIPTEN_KEEPALIVE void player_live(const char* name, double value)
{
    if (name)
    {
        libprojectM::MilkdropPreset::PerFrameContext::LiveValues()[name] = value;
    }
    else
    {
        libprojectM::MilkdropPreset::PerFrameContext::LiveValues().clear();
    }
}

// Draws one frame from `count` samples of 8-bit sound. Returns 0 when the preset's loops ran out of budget.
EMSCRIPTEN_KEEPALIVE int player_render(projectm_handle player, const uint8_t* samples, int count, double time, double fps, int loops)
{
    libprojectM::TimeKeeper::hostTime = time;
    eidolarium_loop_budget = loops;
    projectm_set_fps(player, static_cast<int32_t>(fps + 0.5));
    projectm_pcm_add_uint8(player, samples, count, PROJECTM_MONO);
    projectm_opengl_render_frame(player);
    return eidolarium_loop_budget > 0;
}

EMSCRIPTEN_KEEPALIVE void player_destroy(projectm_handle player)
{
    projectm_destroy(player);
}
}
