-- v0.1.12: 项目创作档案（作者、标签、故事定位、蓝图偏好）
-- 单列 JSON，保持 project 表宽度稳定；旧行默认 '{}'，读取时归一化为完整空档案。
ALTER TABLE project ADD COLUMN meta_json TEXT NOT NULL DEFAULT '{}';
