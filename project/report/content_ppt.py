"""把四个内容模块拼成 build_report_ppt.render 需要的 BLOCKS。"""

import content_a
import content_b
import content_c
import content_d

BLOCKS = content_a.BLOCKS + content_b.BLOCKS + content_c.BLOCKS + content_d.BLOCKS
