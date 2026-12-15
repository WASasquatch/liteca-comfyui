"""LiteCa Feature Cache for ComfyUI: faster diffusion sampling from low-rank feature caches."""

from comfy_api.latest import ComfyExtension, io

from .nodes import NODES

WEB_DIRECTORY = "./web"


class LiteCaExtension(ComfyExtension):
    """The LiteCa Feature Cache node."""

    async def get_node_list(self) -> list[type[io.ComfyNode]]:
        return NODES


async def comfy_entrypoint() -> LiteCaExtension:
    """The extension ComfyUI loads."""
    return LiteCaExtension()


__all__ = ["WEB_DIRECTORY", "comfy_entrypoint"]
